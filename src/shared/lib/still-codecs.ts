import encodeJpeg, { init as initJpeg } from '@jsquash/jpeg/encode.js'
import jpegWasm from '@jsquash/jpeg/codec/enc/mozjpeg_enc.wasm?binary'
import initOxi, { optimise } from '@jsquash/oxipng/codec/pkg/squoosh_oxipng.js'
import oxiWasm from '@jsquash/oxipng/codec/pkg/squoosh_oxipng_bg.wasm?binary'
import { encode as encodePng } from 'fast-png'
import initQuantizer, {
  ImageQuantizer,
  decode_png_to_rgba,
} from 'libimagequant-wasm/wasm/libimagequant_wasm.js'
import quantizerWasm from 'libimagequant-wasm/wasm/libimagequant_wasm_bg.wasm?binary'

let jpegReady: Promise<unknown> | undefined
let oxiReady: Promise<unknown> | undefined
let quantizerReady: Promise<unknown> | undefined

/**
 * Bypass Emscripten’s URL lookup; bytes are already embedded in the bundle.
 * @param name
 */
function embeddedWasmName(name: string): string {
  return name
}

/**
 * Preserve color resolution and search JPEG quality without changing source pixels.
 * @param image
 * @param limit
 */
export async function encodeJpegToLimit(image: ImageData, limit: number | null): Promise<Blob> {
  await (jpegReady ??= initJpeg({ wasmBinary: jpegWasm.buffer, locateFile: embeddedWasmName }))
  /**
   * Encode with fixed 4:4:4 sampling at the requested quality.
   * @param quality
   */
  const encode = (quality: number) =>
    encodeJpeg(image, {
      quality,
      baseline: true,
      progressive: false,
      auto_subsample: false,
      chroma_subsample: 1,
    })
  const full = await encode(100)
  if (limit === null || full.byteLength <= limit) return new Blob([full], { type: 'image/jpeg' })

  let best: ArrayBuffer | undefined
  let lo = 1
  let hi = 99
  while (lo <= hi) {
    const quality = Math.floor((lo + hi) / 2)
    const bytes = await encode(quality)
    if (bytes.byteLength <= limit) {
      best = bytes
      lo = quality + 1
    } else {
      hi = quality - 1
    }
  }
  if (!best) throw new RangeError('JPG cannot fit the byte limit')
  return new Blob([best], { type: 'image/jpeg' })
}

/**
 * Try lossless PNG optimization before reducing colors to an adaptive RGBA palette.
 * @param source
 * @param limit
 */
export async function encodePngToLimit(source: Uint8Array, limit: number | null): Promise<Blob> {
  if (limit === null || source.byteLength <= limit) {
    return new Blob([new Uint8Array(source)], { type: 'image/png' })
  }
  await (oxiReady ??= initOxi(oxiWasm))
  const optimized = optimise(source, 4, false, false)
  if (optimized.byteLength <= limit) return new Blob([optimized], { type: 'image/png' })

  await (quantizerReady ??= initQuantizer({ module_or_path: quantizerWasm }))
  const [data, width, height] = decode_png_to_rgba(source)
  const quantizer = new ImageQuantizer()
  try {
    quantizer.setSpeed(3)
    for (const colors of [256, 192, 128, 96, 64, 32, 16, 8, 4, 2]) {
      quantizer.setMaxColors(colors)
      const result = quantizer.quantizeImage(data, width, height)
      try {
        result.setDithering(0)
        const pixels = result.getPaletteIndices(data, width, height)
        const colors = result.getPalette()
        // fast-png writes tRNS without opaque entries. Put those entries at the end.
        const order = colors
          .map((_, i) => i)
          .sort((a, b) => Number(colors[a][3] === 255) - Number(colors[b][3] === 255))
        const indices = new Uint8Array(order.length)
        order.forEach((old, index) => {
          indices[old] = index
        })
        const bytes = encodePng({
          width,
          height,
          channels: 1,
          data: pixels.map((i) => indices[i]),
          palette: order.map((i) => colors[i]),
        })
        if (bytes.byteLength <= limit) return new Blob([bytes], { type: 'image/png' })
        const packed = optimise(bytes, 2, false, false)
        if (packed.byteLength <= limit) return new Blob([packed], { type: 'image/png' })
      } finally {
        result.free()
      }
    }
    throw new RangeError('PNG cannot fit the byte limit')
  } finally {
    quantizer.free()
  }
}
