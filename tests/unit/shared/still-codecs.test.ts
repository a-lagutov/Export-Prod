import { decode, encode } from 'fast-png'
import { PNG } from 'pngjs'
import { describe, expect, it } from 'vitest'
import { encodeJpegToLimit, encodePngToLimit } from '../../../src/shared/lib/still-codecs'

/** Generate a reproducible textured frame, including opaque and translucent pixels. */
function texturedFrame() {
  const width = 64
  const height = 64
  let seed = 1
  const data = Uint8ClampedArray.from({ length: width * height * 4 }, (_, i) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return i % 4 === 3 ? (i % 8 === 3 ? 255 : 70) : seed >>> 24
  })
  return { data, width, height, colorSpace: 'srgb' as const }
}

/** Find baseline SOF0 component sampling bytes. */
function jpegSampling(bytes: Uint8Array) {
  for (let i = 2; i < bytes.length;) {
    if (bytes[i + 1] === 0xc0) return [bytes[i + 11], bytes[i + 14], bytes[i + 17]]
    i += 2 + (bytes[i + 2] * 256 + bytes[i + 3])
  }
}

describe('embedded still codecs', () => {
  it('fits a JPEG cap using 4:4:4 and rejects an impossible cap', async () => {
    const image = texturedFrame()
    const full = await encodeJpegToLimit(image, null)
    expect(full.size).toBeGreaterThan(4000)
    const blob = await encodeJpegToLimit(image, 4000)
    expect(blob.size).toBeLessThanOrEqual(4000)
    expect(jpegSampling(new Uint8Array(await blob.arrayBuffer()))).toEqual([17, 17, 17])
    await expect(encodeJpegToLimit(image, 1)).rejects.toThrow(RangeError)
  })

  it('optimizes PNG losslessly before changing pixels', async () => {
    const { width, height } = texturedFrame()
    const png = new PNG({ width, height })
    png.data.fill(255)
    const source = PNG.sync.write(png, { deflateLevel: 0 })
    const blob = await encodePngToLimit(source, 1000)
    expect(blob.size).toBeLessThanOrEqual(1000)
    expect(PNG.sync.read(Buffer.from(await blob.arrayBuffer())).data).toEqual(png.data)
  })

  it('uses an indexed PNG and preserves the association of colors and alpha', async () => {
    const source = encode({ ...texturedFrame(), channels: 4 })
    const blob = await encodePngToLimit(source, 6000)
    const bytes = new Uint8Array(await blob.arrayBuffer())
    expect(blob.size).toBeLessThanOrEqual(6000)
    expect(decode(bytes).palette?.length).toBeGreaterThan(0)
    const { data } = PNG.sync.read(Buffer.from(bytes))
    expect(data[3]).toBeGreaterThan(200)
    expect(data[7]).toBeLessThan(110)
    await expect(encodePngToLimit(source, 1)).rejects.toThrow(RangeError)
  })
})
