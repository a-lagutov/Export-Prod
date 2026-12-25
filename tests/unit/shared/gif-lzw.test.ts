import { expect, it } from 'vitest'
import { compactSlides } from '../../../src/shared/lib/gif-lzw'

const palette = Array.from({ length: 256 }, (_, i) => i * 0x010101)
/** Builds indexed grayscale pixels with a fixed palette. */
const frame = (...values: number[]) => ({ palette, indices: Uint8Array.from(values) })
/** Expands grayscale levels to opaque RGBA fixture pixels. */
const source = (...values: number[]) =>
  Uint8ClampedArray.from(values.flatMap((v) => [v, v, v, 255]))

it('keeps fine gradients instead of flattening whole rows to one shade', () => {
  const ramp = Array.from({ length: 128 }, (_, i) => 90 + (i % 24))
  const slide = frame(...ramp)
  const [result] = compactSlides([slide], [source(...ramp)], 16)
  expect(result.indices).toEqual(slide.indices)
})

it('reuses unchanged background inside sparse updates without removing any colors', () => {
  const a = frame(5, 9, 10, 5),
    b = frame(80, 10, 9, 60)
  const slides = compactSlides([a, b], [source(5, 9, 10, 5), source(80, 9, 10, 60)], 0)
  expect(slides[1].indices).toEqual(Uint8Array.of(80, 9, 10, 60))
  expect(slides[1].overlay?.indices).toEqual(Uint8Array.of(80, 0, 0, 60))
  expect(b.indices).toEqual(Uint8Array.of(80, 10, 9, 60))
})

it('does not accumulate color drift over successive small changes', () => {
  const values = [0, 5, 10, 15]
  const slides = compactSlides(
    values.map((v) => frame(v, 0, 5, 10, 15)),
    values.map((v) => source(v, 0, 5, 10, 15)),
    12,
  )
  expect(slides.map((s) => s.indices[0])).toEqual([0, 0, 10, 10])
})

it('preserves transparency and never borrows a color used by an updated pixel', () => {
  const values = [...palette.keys()]
  const a = frame(...values),
    b = frame(...values.slice().reverse())
  const slides = compactSlides([a, b], [source(...values), source(...values.slice().reverse())], 0)
  expect(slides[1].overlay).toBeUndefined()
  const slide = { ...frame(0, 1, 0, 2, 0, 1, 0, 2), transparent: 1 }
  const [result] = compactSlides([slide], [source(...slide.indices)], 16)
  expect(result.indices).toEqual(slide.indices)
  expect(result.transparent).toBe(1)
})
