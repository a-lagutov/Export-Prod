import { encodeJpegToLimit, encodePngToLimit } from './still-codecs'
import * as config from '../config/index'
import * as logger from '../logger'
import { ditherPixels, makeChannelQuantize, DITHER_METHODS } from './dither'
import type { DitherMethod } from './dither'

/** Canvas implementation available in the UI or resize worker. */
type RasterCanvas = HTMLCanvasElement | OffscreenCanvas

/**
 * Creates a canvas in the current execution context.
 * @param width
 * @param height
 */
function createCanvas(width: number, height: number): RasterCanvas {
  if (typeof document === 'undefined') return new OffscreenCanvas(width, height)
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  return canvas
}

/**
 * Decodes PNG bytes into a canvas in the UI or worker.
 * @param pngBytes - Raw PNG data exported from Figma.
 * @returns A canvas element with the image drawn on it.
 */
export async function pngBytesToCanvas(pngBytes: Uint8Array): Promise<RasterCanvas> {
  const blob = new Blob([pngBytes as BlobPart], { type: 'image/png' })
  if (typeof document === 'undefined') {
    const bitmap = await createImageBitmap(blob)
    try {
      const canvas = createCanvas(bitmap.width, bitmap.height)
      canvas.getContext('2d')!.drawImage(bitmap, 0, 0)
      return canvas
    } finally {
      bitmap.close()
    }
  }
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob)
    const img = new Image()
    img.onload = () => {
      const canvas = createCanvas(img.width, img.height)
      canvas.getContext('2d')!.drawImage(img, 0, 0)
      URL.revokeObjectURL(url)
      resolve(canvas)
    }
    img.onerror = () => {
      URL.revokeObjectURL(url)
      reject(new Error('Cannot decode the exported PNG'))
    }
    img.src = url
  })
}

/**
 * Encodes a canvas to a Blob using the specified MIME type and quality.
 * @param canvas - Source canvas to encode.
 * @param mimeType - Target MIME type (e.g. `"image/jpeg"`, `"image/webp"`).
 * @param quality - Encoding quality from 0.0 to 1.0 (ignored for PNG).
 * @returns A Blob encoded in the given MIME type.
 */
export function canvasToBlob(
  canvas: RasterCanvas,
  mimeType: string,
  quality?: number,
): Promise<Blob> {
  if ('convertToBlob' in canvas) return canvas.convertToBlob({ type: mimeType, quality })
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob!), mimeType, quality)
  })
}

/**
 * Creates a temporary canvas from raw RGBA pixel data and encodes it as the given MIME type.
 * @param pixels - RGBA pixel data (4 bytes per pixel, row-major).
 * @param width - Image width in pixels.
 * @param height - Image height in pixels.
 * @param mimeType - Target MIME type (e.g. `"image/jpeg"`).
 * @param quality - Encoding quality 0.0–1.0.
 * @returns An encoded Blob.
 */
function encodeImage(
  pixels: ImageDataArray,
  width: number,
  height: number,
  mimeType: string,
  quality: number,
): Promise<Blob> {
  const canvas = createCanvas(width, height)
  canvas.getContext('2d')!.putImageData(new ImageData(pixels, width, height), 0, 0)
  return canvasToBlob(canvas, mimeType, quality)
}

/**
 * Finds the highest quality value that produces a Blob within the target size,
 * using binary search over the quality range [0.0, 1.0].
 * @param pixels - RGBA pixel data to encode (4 bytes per pixel, row-major).
 * @param width - Image width in pixels.
 * @param height - Image height in pixels.
 * @param mimeType - Target MIME type (JPG or WebP).
 * @param targetSize - Maximum allowed file size in bytes.
 * @returns The largest Blob that fits within targetSize, or the smallest possible if none fit.
 */
async function binarySearchQuality(
  pixels: ImageDataArray,
  width: number,
  height: number,
  mimeType: string,
  targetSize: number,
): Promise<Blob> {
  let low = 0.0,
    high = 1.0,
    best: Blob | null = null

  /**
   * Recursively halves the search range for the remaining number of iterations.
   * @param remainingIterations - How many iterations are left before stopping.
   * @returns The best Blob found so far, or the lowest-quality encode if none fits.
   */
  async function iterate(remainingIterations: number): Promise<Blob> {
    if (remainingIterations <= 0) return best ?? encodeImage(pixels, width, height, mimeType, 0)
    const mid = (low + high) / 2
    const blob = await encodeImage(pixels, width, height, mimeType, mid)
    if (blob.size <= targetSize) {
      best = blob
      low = mid
    } else {
      high = mid
    }
    return iterate(remainingIterations - 1)
  }

  return iterate(config.JPG_SEARCH_ITERATIONS)
}

/**
 * Compresses a JPG or WebP frame to fit within the target size.
 *
 * Strategy: for each of three dithering pre-processing approaches (none, plus
 * Bayer, Floyd-Steinberg, Jarvis-Judice-Ninke at a fixed mild quantisation level
 * of JPG_DITHER_LEVELS), binary-search over quality (0–1) to find the highest
 * quality that fits.  Dithering at a mild level helps break up smooth gradients
 * before DCT encoding, reducing visible banding at moderate-to-low quality.
 * The approach that produces the largest Blob still within the limit is used
 * (most of the size budget consumed = highest quality).
 * @param canvas - Source canvas with the original image.
 * @param mimeType - Target MIME type (`"image/jpeg"` or `"image/webp"`).
 * @param targetSize - Maximum allowed file size in bytes.
 * @returns The best-quality Blob within the target size.
 */
export async function compressRasterToTarget(
  canvas: RasterCanvas,
  mimeType: string,
  targetSize: number,
): Promise<Blob> {
  const { width, height } = canvas
  const originalPixels = canvas.getContext('2d')!.getImageData(0, 0, width, height).data
  const ditheredLevelQuantize = makeChannelQuantize(config.JPG_DITHER_LEVELS)

  const methodsToTry = config.DITHER_METHOD === 'best' ? DITHER_METHODS : [config.DITHER_METHOD]

  let bestBlob: Blob | null = null
  let bestLabel: DitherMethod | 'none' = 'none'

  if (config.JPG_DITHER_CANDIDATES) {
    // Candidates mode: try original + all dithered versions, pick the largest blob ≤ limit.
    const candidates: Array<{ label: DitherMethod | 'none'; pixels: ImageDataArray }> = [
      { label: 'none', pixels: originalPixels },
      ...methodsToTry.map((method) => ({
        label: method,
        pixels: ditherPixels(method, originalPixels, width, height, ditheredLevelQuantize),
      })),
    ]
    for (const { label, pixels } of candidates) {
      const blob = await binarySearchQuality(pixels, width, height, mimeType, targetSize)
      const blobFits = blob.size <= targetSize
      const bestFits = bestBlob !== null && bestBlob.size <= targetSize
      // Prefer blobs within the limit (largest wins); if none fit, prefer smallest (min excess).
      if (
        !bestBlob ||
        (blobFits && (!bestFits || blob.size > bestBlob.size)) ||
        (!blobFits && !bestFits && blob.size < bestBlob.size)
      ) {
        bestBlob = blob
        bestLabel = label
      }
    }
  } else {
    // Fixed mode: always apply dithering, no comparison with original.
    const method = methodsToTry[methodsToTry.length - 1] // last = highest quality
    const dithered = ditherPixels(method, originalPixels, width, height, ditheredLevelQuantize)
    bestBlob = await binarySearchQuality(dithered, width, height, mimeType, targetSize)
    bestLabel = method
  }

  logger.log(
    `${mimeType.split('/')[1]} compress: method=${bestLabel} size=${bestBlob?.size ?? 0}/${targetSize}`,
  )

  return bestBlob!
}

/**
 * Converts a raw Figma PNG to the requested format, respecting the byte limit.
 * @param pngBytes - Original PNG bytes from Figma.
 * @param format - Target format: JPG, PNG or WebP.
 * @param limit - Maximum bytes, or null for no limit.
 */
export async function convertFrame(
  pngBytes: Uint8Array,
  format: string,
  limit: number | null,
): Promise<Blob> {
  if (format === 'png') return encodePngToLimit(pngBytes, limit)

  const canvas = await pngBytesToCanvas(pngBytes)
  if (format === 'jpg') {
    const context = canvas.getContext('2d')!
    // Match Canvas JPEG's black matte when the frame has transparency.
    context.globalCompositeOperation = 'destination-over'
    context.fillStyle = '#000'
    context.fillRect(0, 0, canvas.width, canvas.height)
    return encodeJpegToLimit(context.getImageData(0, 0, canvas.width, canvas.height), limit)
  }

  return limit
    ? compressRasterToTarget(canvas, 'image/webp', limit)
    : canvasToBlob(canvas, 'image/webp', 1)
}
