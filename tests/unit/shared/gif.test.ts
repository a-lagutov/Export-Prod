import { createRequire } from 'node:module'
import { decode, decodeFrames } from 'modern-gif'
import { describe, expect, it } from 'vitest'
import { assembleGif } from '../../../src/shared/lib/gif'

const { PNG } = createRequire(import.meta.url)('pngjs')
const width = 32
const height = 16

/** Generate a real lossless PNG without mocking the codec or browser APIs. */
function png(pixels: Uint8Array, w = width, h = height): ArrayBuffer {
  return Uint8Array.from(PNG.sync.write({ width: w, height: h, data: Buffer.from(pixels) })).buffer
}

const red = new Uint8Array(width * height * 4)
for (let i = 0; i < red.length; i += 4) red.set([255, 0, 0, 255], i)
const blueDot = red.slice()
blueDot.set([0, 0, 255, 255], (width * 7 + 10) * 4)
const source = [png(red), png(blueDot), png(blueDot)]

describe('assembleGif', () => {
  it('keeps duplicate frames, order, native size, timing, loop and delta rectangles', async () => {
    const gif = await assembleGif(source, width, height, 420, null)
    const bytes = await gif.arrayBuffer()
    const info = decode(bytes)
    expect(gif.type).toBe('image/gif')
    expect(info).toMatchObject({ width, height, loopCount: 0, looped: true, colorTableSize: 256 })
    expect(info.frames[1]).toMatchObject({ left: 10, top: 7, width: 1, height: 1 })
    const frames = decodeFrames(bytes)
    expect(frames.map((f) => f.delay)).toEqual([420, 420, 420])
    expect(frames.map((f) => Array.from(f.data))).toEqual(
      [red, blueDot, blueDot].map((f) => Array.from(f)),
    )
    expect((await assembleGif(source, width, height, 420, gif.size)).size).toBeLessThanOrEqual(
      gif.size,
    )
  })

  it('averages 2× pixels before quantizing at the requested GIF size', async () => {
    const pixels = Uint8Array.from([
      255, 0, 0, 255, 255, 255, 0, 255, 10, 80, 160, 255, 255, 0, 0, 0, 0, 255, 0, 126, 0, 255, 0, 0,
      255, 0, 0, 255, 255, 255, 0, 255, 10, 80, 160, 255, 255, 0, 0, 0, 0, 255, 0, 126, 0, 255, 0, 0,
    ])
    const gif = await assembleGif([png(pixels, 6, 2)], 3, 1, 3000, 1000)
    const bytes = await gif.arrayBuffer()
    expect(decode(bytes)).toMatchObject({ width: 3, height: 1, loopCount: 0 })
    const [frame] = decodeFrames(bytes)
    expect(frame.delay).toBe(3000)
    expect([...frame.data]).toEqual([255, 128, 0, 255, 10, 80, 160, 255, 0, 0, 0, 0])
  })

  it('keeps every palette at 256 entries and rejects a cap requiring fewer colors', async () => {
    const gradient = red.slice()
    for (let i = 0; i < gradient.length; i += 4)
      gradient.set([i % 251, (i * 3) % 253, i % 127, 255], i)
    const frames = [png(gradient), png(red)]
    const gif = await assembleGif(frames, width, height, 700, 3000)
    const info = decode(await gif.arrayBuffer())
    expect(info.colorTableSize).toBe(256)
    for (const frame of info.frames) {
      if (frame.localColorTable) expect(frame.colorTableSize).toBe(256)
    }
    // The old palette search could fit these frames in 832 bytes at 96 colors.
    await expect(assembleGif(frames, width, height, 700, 832)).rejects.toThrow(/832 byte/)
  })

  it('fits a tight cap without dropping any of the 256 displayed shades', async () => {
    const pixels = red.slice()
    for (let i = 0; i < width * height; i++) {
      const shade = i < 256 ? i : 110 + ((i * 13 + Math.floor(i / 7)) % 16)
      pixels.set([shade, shade, shade, 255], i * 4)
    }
    const frames = [png(pixels)]
    const original = await assembleGif(frames, width, height, 3000, null)
    const cap = original.size - 40
    const gif = await assembleGif(frames, width, height, 3000, cap)
    expect(gif.size).toBeLessThanOrEqual(cap)
    const bytes = await gif.arrayBuffer()
    expect(decode(bytes).colorTableSize).toBe(256)
    const [frame] = decodeFrames(bytes)
    expect(frame.delay).toBe(3000)
    expect(new Set(frame.data.filter((_, i) => i % 4 === 0)).size).toBe(256)
  })

  it('fits sparse changes across the entire slide without degrading the underlying image', async () => {
    const base = red.slice()
    for (let i = 0; i < width * height; i++) {
      const shade = (i * 173 + Math.floor(i / 17)) % 251
      base.set([shade, shade, shade, 255], i * 4)
    }
    const updated = base.slice()
    updated.set([255, 0, 0, 255], 0)
    updated.set([0, 0, 255, 255], updated.length - 4)
    const gif = await assembleGif([png(base), png(updated)], width, height, 3000, 1450)
    const bytes = await gif.arrayBuffer()
    const decoded = decodeFrames(bytes)
    expect(decoded.map((f) => Array.from(f.data))).toEqual(
      [base, updated].map((f) => Array.from(f)),
    )
    expect(gif.size).toBeLessThanOrEqual(1450)
  })

  it('clears opaque pixels that turn transparent', async () => {
    const transparent = red.slice()
    transparent[3] = 0
    const gif = await assembleGif([png(red), png(transparent)], width, height, 3000, null)
    expect(decodeFrames(await gif.arrayBuffer())[1].data[3]).toBe(0)
  })

  it('rejects mismatched sizes and impossible limits rather than returning an invalid GIF', async () => {
    await expect(assembleGif(source, width + 1, height, 420, null)).rejects.toThrow(/dimensions/)
    await expect(assembleGif(source, width, height, 420, 1)).rejects.toThrow(/1 byte/)
  })
})
