import type { Indexed } from './gif-quality'

/** Full displayed pixels for validation, plus an optional transparent update for the writer. */
export type Slide = Indexed & { overlay?: Indexed }

const DICTIONARY_SIZE = 4096
const FIRST_PHRASE = 258 // 256 literal indices followed by Clear and End

/**
 * Follow the GIF writer's dictionary. Prefer exact matches, then a close continuation
 * of the current phrase. Carry only part of its colour error to the next pixel.
 * @param frame - Private copy of the indexed stream to optimise in place.
 * @param source - Original RGBA slide.
 * @param tolerance - RGB RMS threshold for an approximate match.
 * @param lookAhead - Also match the beginning of a future phrase as a last resort.
 */
function matchPhrases(
  frame: Indexed,
  source: Uint8ClampedArray,
  tolerance: number,
  lookAhead: boolean,
) {
  const { indices, palette, transparent } = frame
  const counts = new Uint32Array(256)
  for (const index of indices) counts[index]++
  // Each prefix owns a linked list of continuations, indexed by LZW code.
  const head = new Uint16Array(DICTIONARY_SIZE)
  const next = new Uint16Array(DICTIONARY_SIZE)
  const tail = new Uint8Array(DICTIONARY_SIZE)
  const recent = new Int16Array(256).fill(-1)
  let code = FIRST_PHRASE,
    prefix = indices[0]
  let dr = 0,
    dg = 0,
    db = 0
  for (let i = 1; i < indices.length; i++) {
    const index = indices[i]
    const r = source[4 * i] + dr,
      g = source[4 * i + 1] + dg,
      b = source[4 * i + 2] + db
    let match = 0,
      best = 3 * tolerance * tolerance
    for (let k = head[prefix]; k; k = next[k]) {
      const candidate = tail[k]
      if (candidate === index) {
        match = k
        break
      }
      if (index === transparent || candidate === transparent || counts[index] === 1) continue
      const color = palette[candidate]
      const error =
        (r - (color >> 16)) ** 2 + (g - ((color >> 8) & 255)) ** 2 + (b - (color & 255)) ** 2
      if (error < best) {
        match = k
        best = error
      }
    }
    if (match) {
      prefix = match
      const chosen = tail[match]
      counts[index]--
      counts[chosen]++
      indices[i] = chosen
      const color = palette[chosen]
      if (chosen !== transparent) {
        dr = (r - (color >> 16)) * 0.35
        dg = (g - ((color >> 8) & 255)) * 0.35
        db = (b - (color & 255)) * 0.35
        continue
      }
    } else {
      // At a dead end, look ahead by one pixel. If the literal has a single,
      // incompatible continuation, a close prefix may already encode the next pair.
      const only = head[index]
      if (
        lookAhead &&
        !head[prefix] &&
        only &&
        !next[only] &&
        i + 1 < indices.length &&
        tail[only] !== indices[i + 1]
      ) {
        const alt = recent[indices[i + 1]]
        if (alt >= 0 && alt !== transparent && index !== transparent && counts[index] > 1) {
          const color = palette[alt]
          const error =
            (r - (color >> 16)) ** 2 + (g - ((color >> 8) & 255)) ** 2 + (b - (color & 255)) ** 2
          if (error < best) {
            counts[index]--
            counts[alt]++
            indices[i] = alt
          }
        }
      }
      if (code === DICTIONARY_SIZE) {
        head.fill(0)
        recent.fill(-1)
        code = FIRST_PHRASE
      } else {
        if (prefix < 256) recent[indices[i]] = prefix
        tail[code] = indices[i]
        next[code] = head[prefix]
        head[prefix] = code++
      }
      prefix = indices[i]
    }
    dr = dg = db = 0
  }
}

/**
 * Reuse background pixels across opaque, shared-palette slides. Compare with the last
 * written source, not the last input, so gradual changes cannot disappear indefinitely.
 * @param frames - Untouched quantizer output.
 * @param sources - Original RGBA slides in playback order.
 * @param tolerance - Zero for exact source reuse only, positive for lossy LZW matching.
 * @param lookAhead - Try more aggressive pair matching if normal matches failed.
 * @returns Composited slides and their encoded updates.
 */
export function compactSlides(
  frames: Indexed[],
  sources: Uint8ClampedArray[],
  tolerance: number,
  lookAhead = false,
): Slide[] {
  const reuse = frames.every((f) => f.palette === frames[0].palette && f.transparent === undefined)
  const reference = sources[0].slice()
  const seen = new Uint8Array(256)
  const slides: Slide[] = []
  const threshold = 3 * Math.min(6, tolerance) ** 2
  for (const [i, frame] of frames.entries()) {
    const source = sources[i]
    const indices = frame.indices.slice()
    const stream = { ...frame, indices }
    if (reuse && i > 0) {
      const used = new Uint8Array(256)
      const skip = new Uint8Array(indices.length)
      for (let j = 0; j < indices.length; j++) {
        const p = j * 4
        const diff =
          (reference[p] - source[p]) ** 2 +
          (reference[p + 1] - source[p + 1]) ** 2 +
          (reference[p + 2] - source[p + 2]) ** 2
        if (diff <= threshold && seen[indices[j]]) skip[j] = 1
        else used[indices[j]] = 1
      }
      // Only borrow an entry absent from the updates. Never shrink the palette.
      const key = used.indexOf(0)
      if (key !== -1 && skip.includes(1)) {
        stream.transparent = key
        for (let j = 0; j < indices.length; j++) if (skip[j]) indices[j] = key
      }
    }
    if (tolerance) matchPhrases(stream, source, tolerance, lookAhead)
    if (reuse && stream.transparent !== undefined) {
      const displayed = indices.slice()
      for (let j = 0; j < indices.length; j++) {
        if (indices[j] === stream.transparent) displayed[j] = slides[i - 1].indices[j]
        else {
          const p = j * 4
          reference[p] = source[p]
          reference[p + 1] = source[p + 1]
          reference[p + 2] = source[p + 2]
        }
      }
      slides.push({ ...frame, indices: displayed, overlay: stream })
    } else {
      if (reuse) reference.set(source)
      slides.push(stream)
    }
    if (reuse) for (const index of slides[i].indices) seen[index] = 1
  }
  return slides
}
