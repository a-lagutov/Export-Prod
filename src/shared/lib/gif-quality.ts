/** Palette and per-pixel indices for a quantized GIF frame. */
export type Indexed = { indices: Uint8Array; palette: number[]; transparent?: number }

const TILE = 4
const MAX_SMOOTH_RANGE = 16

/**
 * Rank verified GIFs by mean channel RMS, banding, local contrast loss/noise and static-area flicker.
 * @param frames - Full indexed slides, before delta cropping.
 * @param source - Original RGBA frames stacked vertically with binary alpha.
 * @param width - Native frame width in pixels.
 * @returns Lower is better. Artifact penalties are heuristics in RGB units.
 */
export function scoreGif(frames: Indexed[], source: Uint8ClampedArray, width: number): number {
  const count = frames[0].indices.length
  const height = count / width
  let score = 0
  for (const [i, frame] of frames.entries()) {
    const prev = (i + frames.length - 1) % frames.length
    const previous = frames[prev]
    const squared = [0, 0, 0]
    let visible = 0,
      bands = 0,
      detail = 0,
      flicker = 0
    const bias = [0, 0, 0],
      low = [0, 0, 0],
      high = [0, 0, 0]
    for (let y = 0; y < height; y += TILE) {
      for (let x = 0; x < width; x += TILE) {
        bias.fill(0)
        low.fill(255)
        high.fill(0)
        let samples = 0
        for (let row = y; row < Math.min(y + TILE, height); row++) {
          for (let col = x; col < Math.min(x + TILE, width); col++) {
            const pixel = row * width + col
            const p = (i * count + pixel) * 4
            if (!source[p + 3]) continue
            samples++
            const q = (prev * count + pixel) * 4
            const unchanged =
              i !== prev &&
              source[q + 3] &&
              source[p] === source[q] &&
              source[p + 1] === source[q + 1] &&
              source[p + 2] === source[q + 2]
            const rgb = frame.palette[frame.indices[pixel]]
            const prior = previous.palette[previous.indices[pixel]]
            const right = col + 1 < width && source[p + 7]
            const down = row + 1 < height && source[p + width * 4 + 3]
            const rightRgb = right ? frame.palette[frame.indices[pixel + 1]] : 0
            const downRgb = down ? frame.palette[frame.indices[pixel + width]] : 0
            for (let c = 0; c < 3; c++) {
              const shift = 16 - 8 * c
              const actual = (rgb >> shift) & 255
              const original = source[p + c]
              const error = actual - original
              // Preserve the source's pixel-to-pixel contrast, including antialiased edges.
              if (right) detail += (error - (((rightRgb >> shift) & 255) - source[p + 4 + c])) ** 2
              if (down)
                detail += (error - (((downRgb >> shift) & 255) - source[p + width * 4 + c])) ** 2
              squared[c] += error * error
              bias[c] += error
              low[c] = Math.min(low[c], original)
              high[c] = Math.max(high[c], original)
              if (unchanged) flicker += (actual - ((prior >> shift) & 255)) ** 2
            }
          }
        }
        visible += samples
        // Coherent errors survive spatial averaging; balanced dither largely cancels.
        const range = Math.max(high[0] - low[0], high[1] - low[1], high[2] - low[2])
        if (range > 0 && range <= MAX_SMOOTH_RANGE) {
          bands += (bias[0] ** 2 + bias[1] ** 2 + bias[2] ** 2) / samples
        }
      }
    }
    if (!visible) continue
    for (const sum of squared) score += Math.sqrt(sum / visible) / 3
    // Normalize by visible area so small patches cannot dominate the whole slide.
    score +=
      Math.sqrt(bands / (3 * visible)) +
      Math.sqrt(flicker / (3 * visible)) / 2 +
      0.5 * Math.sqrt(detail / (6 * visible))
  }
  return score / frames.length
}
