import { expect, it } from 'vitest'
import { scoreGif } from '../../../src/shared/lib/gif-quality'

/** Grayscale fixtures with the same RGB value in all three channels. */
const source = (...values: number[]) =>
  Uint8ClampedArray.from(values.flatMap((v) => [v, v, v, 255]))
/** Builds an indexed frame with one grayscale palette entry per sample. */
const frame = (...values: number[]) => ({
  indices: Uint8Array.from(values.keys()),
  palette: values.map((v) => v * 0x010101),
})

it('averages RMS per channel and frame rather than pooling all squared errors', () => {
  const reference = source(0, 0, 20, 20)
  const first = { indices: new Uint8Array(2), palette: [0x060000] }
  expect(scoreGif([first, frame(20, 20)], reference, 2)).toBeCloseTo(1)
})

it('penalizes coherent bands more than balanced noise of equal RGB error on a ramp', () => {
  const ramp = source(10, 11, 12, 13, 14, 15, 16, 17)
  const bands = frame(8, 9, 10, 11, 16, 17, 18, 19)
  const noise = frame(8, 13, 10, 15, 12, 17, 14, 19)
  expect(scoreGif([bands], ramp, 8)).toBeGreaterThan(scoreGif([noise], ramp, 8))
  expect(scoreGif([bands], ramp, 1)).toBeGreaterThan(scoreGif([noise], ramp, 1))
})

it('penalizes flicker only where the original is unchanged, including the loop boundary', () => {
  const stable = scoreGif([frame(99), frame(99)], source(100, 100), 1)
  expect(stable).toBeCloseTo(1)
  expect(scoreGif([frame(99), frame(101)], source(100, 100), 1)).toBeGreaterThan(stable)
  expect(scoreGif([frame(99), frame(201)], source(100, 200), 1)).toBeCloseTo(stable)
  expect(scoreGif([frame(99), frame(201), frame(101)], source(100, 200, 100), 1)).toBeGreaterThan(
    stable,
  )
})

it('ignores invisible colours and index changes that preserve the displayed colour', () => {
  const blank = new Uint8ClampedArray([10, 20, 30, 0])
  expect(scoreGif([frame(190)], blank, 1)).toBe(0)
  expect(
    scoreGif([frame(1), { indices: Uint8Array.of(1), palette: [0, 0x010101] }], source(1, 1), 1),
  ).toBe(0)
})

it('prefers a clean, continuous antialiased contour to equally accurate speckled pixels', () => {
  const reference = source(240, 180, 60, 240, 180, 60, 240, 180, 60)
  const smooth = frame(240, 168, 60, 240, 168, 60, 240, 168, 60)
  const jagged = frame(240, 168, 60, 240, 192, 60, 240, 168, 60)
  expect(scoreGif([smooth], reference, 3)).toBeLessThan(scoreGif([jagged], reference, 3))
})

it('prefers a uniform skin tone to equally accurate alternating speckles', () => {
  const reference = source(180, 180, 180, 180)
  expect(scoreGif([frame(176, 176, 176, 176)], reference, 2)).toBeLessThan(
    scoreGif([frame(176, 184, 184, 176)], reference, 2),
  )
})
