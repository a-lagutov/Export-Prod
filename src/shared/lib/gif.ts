import init, {
  ImageQuantizer,
  decode_png_to_rgba as decodePng,
} from 'libimagequant-wasm/wasm/libimagequant_wasm.js'
import wasm from 'libimagequant-wasm/wasm/libimagequant_wasm_bg.wasm?binary'
import { GifReader, GifWriter } from 'omggif'
import { log } from '../logger'
import { scoreGif, type Indexed } from './gif-quality'
import { compactSlides, type Slide } from './gif-lzw'

const QUANTIZER_SPEED = 1
const PALETTE_SIZE = 256
const MAX_LZW_TOLERANCE = 20

/**
 * Quantize one native image or the entire vertical strip with pngquant's engine.
 * @param quantizer
 * @param pixels
 * @param width
 * @param strength
 */
const indexImage = (
  quantizer: ImageQuantizer,
  pixels: Uint8ClampedArray,
  width: number,
  strength: number,
): Indexed => {
  const height = pixels.length / (4 * width)
  const result = quantizer.quantizeImage(pixels, width, height)
  try {
    result.setDithering(strength)
    const indices = result.getPaletteIndices(pixels, width, height)
    const rgba = result.getPalette()
    const palette = rgba.map(([r, g, b]) => (r << 16) | (g << 8) | b)
    const transparent = rgba.findIndex((color) => color[3] < 128)
    // Pad unused entries without adding colours to the source artwork.
    while (palette.length < PALETTE_SIZE) palette.push(0)
    return { indices, palette, transparent: transparent < 0 ? undefined : transparent }
  } finally {
    result.free()
  }
}

/**
 * Keep even an unchanged slide as a timed one-pixel frame. Compare colours, not local indices.
 * @param frame
 * @param previous
 * @param width
 * @param height
 */
const delta = (frame: Indexed, previous: Indexed | undefined, width: number, height: number) => {
  if (!previous) return { x: 0, y: 0, width, height, data: frame.indices }
  let left = width,
    top = height,
    right = -1,
    bottom = -1
  for (let i = 0; i < frame.indices.length; i++) {
    if (frame.palette[frame.indices[i]] === previous.palette[previous.indices[i]]) continue
    const x = i % width,
      y = Math.floor(i / width)
    left = Math.min(left, x)
    top = Math.min(top, y)
    right = Math.max(right, x)
    bottom = Math.max(bottom, y)
  }
  if (right < 0) return { x: 0, y: 0, width: 1, height: 1, data: frame.indices.subarray(0, 1) }
  const w = right - left + 1,
    h = bottom - top + 1
  const data = new Uint8Array(w * h)
  for (let y = 0; y < h; y++) {
    const offset = (top + y) * width + left
    data.set(frame.indices.subarray(offset, offset + w), y * w)
  }
  return { x: left, y: top, width: w, height: h, data }
}

/**
 * Encode indexed frames and verify the actual GIF, including order and colour fidelity.
 * @param frames
 * @param source
 * @param width
 * @param height
 * @param ticks
 * @param local
 * @param limit
 */
const encode = (
  frames: Slide[],
  source: Uint8ClampedArray,
  width: number,
  height: number,
  ticks: number,
  local: boolean,
  limit: number | null,
) => {
  // GIF LZW codes are at most 12 bits. Include frame tables, control blocks and trailer.
  const buffer = new Uint8Array(
    Math.min(limit ?? Infinity, 1024 + frames.length * (1024 + width * height * 2)),
  )
  const writer = new GifWriter(buffer, width, height, { loop: 0, palette: frames[0].palette })
  const clear = frames.some((frame) => frame.transparent !== undefined)
  for (const [i, frame] of frames.entries()) {
    const rect = delta(
      frame.overlay ?? frame,
      clear || frame.overlay ? undefined : frames[i - 1],
      width,
      height,
    )
    // omggif accepts typed arrays; its declaration only lists number[].
    const end = writer.addFrame(
      rect.x,
      rect.y,
      rect.width,
      rect.height,
      rect.data as unknown as number[],
      {
        palette: local && i > 0 ? frame.palette : undefined,
        delay: ticks,
        disposal: clear ? 2 : 1,
        transparent: frame.overlay?.transparent ?? frame.transparent,
      },
    )
    if (end >= buffer.length) return null
  }
  const bytes = buffer.slice(0, writer.end())
  const reader = new GifReader(bytes)
  if (
    reader.width !== width ||
    reader.height !== height ||
    reader.loopCount() !== 0 ||
    reader.numFrames() !== frames.length
  )
    throw new Error('Invalid GIF metadata')
  const pixels = new Uint8Array(width * height * 4)
  for (const [i, frame] of frames.entries()) {
    const info = reader.frameInfo(i)
    if (info.palette_size !== PALETTE_SIZE) throw new Error('Invalid GIF palette size')
    if (info.delay !== ticks) throw new Error('Invalid GIF timing')
    if (clear) pixels.fill(0)
    reader.decodeAndBlitFrameRGBA(i, pixels)
    const offset = i * pixels.length
    for (let p = 0; p < pixels.length; p += 4) {
      const index = frame.indices[p / 4]
      const transparent = index === frame.transparent
      const rgb = (pixels[p] << 16) | (pixels[p + 1] << 8) | pixels[p + 2]
      if ((pixels[p + 3] === 0) !== transparent || (!transparent && rgb !== frame.palette[index]))
        throw new Error('GIF pixel mismatch')
      if (pixels[p + 3] !== source[offset + p + 3]) return null
    }
  }
  return { bytes, score: scoreGif(frames, source, width) }
}

/**
 * Average each 2×2 block in premultiplied alpha so invisible colours cannot bleed.
 * @param pixels
 * @param width
 * @param target
 */
const downsample2x = (pixels: Uint8ClampedArray, width: number, target: Uint8ClampedArray) => {
  const stride = width * 8
  for (let y = 0, out = 0; out < target.length; y++) {
    for (let x = 0; x < width; x++, out += 4) {
      const p = y * stride * 2 + x * 8
      const a = pixels[p + 3]
      const b = pixels[p + 7]
      const c = pixels[p + stride + 3]
      const d = pixels[p + stride + 7]
      const alpha = a + b + c + d
      if (alpha < 4 * 128 - 2) continue
      for (let channel = 0; channel < 3; channel++) {
        const i = p + channel
        const sum =
          pixels[i] * a + pixels[i + 4] * b + pixels[i + stride] * c + pixels[i + stride + 4] * d
        target[out + channel] = Math.round(sum / alpha)
      }
      target[out + 3] = 255
    }
  }
}

/**
 * Assemble lossless Figma renders with the embedded libimagequant engine.
 * @param framesData - Source PNG frames in playback order, rendered at 1× or 2×.
 * @param width - Native width in pixels.
 * @param height - Native height in pixels.
 * @param delay - Frame delay in milliseconds, rounded to GIF centiseconds.
 * @param limit - Maximum GIF bytes, or null for unlimited.
 * @returns A verified GIF, never an oversized fallback.
 */
export async function assembleGif(
  framesData: ArrayBuffer[],
  width: number,
  height: number,
  delay: number,
  limit: number | null,
): Promise<Blob> {
  const ticks = Math.round(delay / 10)
  if (!framesData.length || !Number.isInteger(ticks) || ticks < 1 || ticks > 65535)
    throw new Error('Invalid GIF timing or frame count')
  await init({ module_or_path: wasm })
  const count = width * height
  const stack = new Uint8ClampedArray(count * 4 * framesData.length)
  let supersampled = false
  const sources = framesData.map((data, i) => {
    const [pixels, w, h] = decodePng(new Uint8Array(data))
    const frame = stack.subarray(i * count * 4, (i + 1) * count * 4)
    if (w === 2 * width && h === 2 * height) {
      supersampled = true
      downsample2x(pixels, width, frame)
    } else {
      if (w !== width || h !== height) throw new Error('GIF frame dimensions do not match')
      frame.set(pixels)
      // GIF supports one binary transparency index, not partial alpha.
      for (let p = 3; p < frame.length; p += 4) frame[p] = frame[p] < 128 ? 0 : 255
    }
    return frame
  })
  const quantizer = new ImageQuantizer()
  try {
    quantizer.setSpeed(QUANTIZER_SPEED)
    quantizer.setMaxColors(PALETTE_SIZE)
    const retries: { frames: Indexed[]; local: boolean; strategy: string }[] = []
    /** Encoded GIF candidate and the strategy that produced it. */
    type Candidate = NonNullable<ReturnType<typeof encode>> & { strategy: string }
    let best: Candidate | undefined
    /** Prefers lower visual error, then fewer bytes at equal error. */
    const pick = (current: Candidate | undefined, candidate: Candidate) =>
      !current ||
      candidate.score < current.score ||
      (candidate.score === current.score && candidate.bytes.length < current.bytes.length)
        ? candidate
        : current
    for (const strength of [1, 0.7, 0]) {
      // On supersampled renders, use no dither only if both dithered levels miss the cap.
      if (supersampled && strength === 0 && best) break
      for (const local of sources.length === 1 ? [false] : [false, true]) {
        // Yield between candidates so the iframe can paint progress and handle cancellation.
        await new Promise((resolve) => setTimeout(resolve, 0))
        const shared = local ? null : indexImage(quantizer, stack, width, strength)
        const frames = sources.map((pixels, i) =>
          shared
            ? { ...shared, indices: shared.indices.subarray(i * count, (i + 1) * count) }
            : indexImage(quantizer, pixels, width, strength),
        )
        const candidate = encode(frames, stack, width, height, ticks, local, limit)
        const strategy = `${local ? 'per-frame' : 'shared'}/floyd=${strength}`
        if (candidate) best = pick(best, { ...candidate, strategy })
        else if (!best && limit !== null) retries.push({ frames, local, strategy })
      }
    }
    // Keep source-identical pixels in place before considering any lossy matches.
    if (!best && sources.length > 1) {
      for (const { frames, local, strategy } of retries) {
        if (local) continue
        const candidate = encode(
          compactSlides(frames, sources, 0),
          stack,
          width,
          height,
          ticks,
          false,
          limit,
        )
        if (candidate) best = pick(best, { ...candidate, strategy: `${strategy}/overlay` })
      }
    }
    for (const lookAhead of [false, true]) {
      if (best) break
      for (const { frames, local, strategy } of retries) {
        let low = 1,
          high = MAX_LZW_TOLERANCE
        while (low <= high) {
          await new Promise((resolve) => setTimeout(resolve, 0))
          const tolerance = Math.floor((low + high) / 2)
          const slides = compactSlides(frames, sources, tolerance, lookAhead)
          const candidate = encode(slides, stack, width, height, ticks, local, limit)
          if (candidate) {
            best = pick(best, {
              ...candidate,
              strategy: `${strategy}/lzw=${tolerance}${lookAhead ? '/pairs' : ''}`,
            })
            high = tolerance - 1
          } else low = tolerance + 1
        }
      }
    }
    if (best) {
      log(
        `gif compress: ${best.strategy} speed=${QUANTIZER_SPEED} score=${best.score.toFixed(3)} colors=${PALETTE_SIZE} bytes=${best.bytes.length}/${limit ?? 'unlimited'}`,
      )
      return new Blob([best.bytes], { type: 'image/gif' })
    }
  } finally {
    quantizer.free()
  }
  throw new RangeError(`GIF cannot fit the ${limit} byte cap`)
}
