import { afterEach, describe, expect, it, vi } from 'vitest'
import { decodeFrames } from 'modern-gif'
import { installFakeCanvas, installFakeImages } from '../../support/fake-canvas'

const CONFIG_MODULE = '../../../src/shared/config/index'
const WIDTH = 8
const HEIGHT = 8
const SOURCE_FRAMES = [
  Uint8ClampedArray.from({ length: WIDTH * HEIGHT * 4 }, (_, index) =>
    index % 4 === 0 || index % 4 === 3 ? 255 : 0,
  ),
  Uint8ClampedArray.from({ length: WIDTH * HEIGHT * 4 }, (_, index) => (index % 4 >= 2 ? 255 : 0)),
]

/** Runs the production GIF encoder with synthetic PNG decoding and a real encoder. */
async function renderGif(limit: number | null, overrides: Record<string, unknown> = {}) {
  vi.resetModules()
  vi.doMock(CONFIG_MODULE, async (importOriginal) => ({
    ...(await importOriginal<object>()),
    ...overrides,
  }))
  const log = vi.spyOn(console, 'log').mockImplementation(() => {})
  const { assembleGif } = await import('../../../src/shared/lib/gif')
  installFakeCanvas(() => 0)
  installFakeImages(WIDTH, HEIGHT, SOURCE_FRAMES)
  const source = SOURCE_FRAMES.map(() => new ArrayBuffer(1))
  const gif = await assembleGif(source, WIDTH, HEIGHT, 420, limit)
  return { gif, frames: decodeFrames(await gif.arrayBuffer()), log }
}

afterEach(() => {
  vi.doUnmock(CONFIG_MODULE)
})

describe('assembleGif', () => {
  it('preserves dimensions, order, colour and configured timing without a limit', async () => {
    const { gif, frames } = await renderGif(null)

    expect(gif.type).toBe('image/gif')
    expect(frames.map(({ width, height, delay }) => ({ width, height, delay }))).toEqual([
      { width: WIDTH, height: HEIGHT, delay: 420 },
      { width: WIDTH, height: HEIGHT, delay: 420 },
    ])
    expect(frames.map((frame) => Array.from(frame.data))).toEqual(
      SOURCE_FRAMES.map((source) => Array.from(source)),
    )
  })

  it.each([
    [true, 'best', 'jarvis-judice-ninke'],
    [true, 'bayer', 'bayer'],
    [false, 'best', 'jarvis-judice-ninke'],
    [false, 'floyd-steinberg', 'floyd-steinberg'],
  ])('honours the limit with candidates=%s, method=%s', async (candidates, method, selected) => {
    const limit = 2_000
    const { gif, frames, log } = await renderGif(limit, {
      GIF_DITHER_CANDIDATES: candidates,
      DITHER_METHOD: method,
    })

    expect(gif.size).toBeLessThanOrEqual(limit)
    expect(frames).toHaveLength(2)
    expect(log).toHaveBeenCalledWith(expect.stringContaining(`gif compress: method=${selected}`))
  })

  it('returns a decodable smallest-palette fallback when no candidate fits', async () => {
    const { gif, frames, log } = await renderGif(1)

    expect(gif.size).toBeGreaterThan(1)
    expect(frames).toHaveLength(2)
    expect(log).toHaveBeenCalledWith(expect.stringContaining('method=none maxColors=0'))
  })
})
