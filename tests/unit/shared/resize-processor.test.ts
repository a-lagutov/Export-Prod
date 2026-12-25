import { beforeEach, expect, it, vi } from 'vitest'
import { createResizeProcessor } from '../../../src/shared/lib/resize-processor'
import { convertFrame } from '../../../src/shared/lib/compression'

vi.mock('../../../src/shared/lib/compression', () => ({ convertFrame: vi.fn() }))
vi.mock('../../../src/shared/lib/gif', () => ({ assembleGif: vi.fn() }))

/** Worker stub with explicit delivery for protocol tests. */
class FakeWorker {
  static latest: FakeWorker
  onmessage?: (event: { data: unknown }) => void
  onerror?: () => void
  postMessage = vi.fn()
  terminate = vi.fn()

  /** Registers the instance created by the processor under test. */
  constructor() {
    FakeWorker.latest = this
  }

  /** Dispatches a worker message to the processor. */
  deliver(data: unknown) {
    this.onmessage?.({ data })
  }
}

beforeEach(() => {
  vi.stubGlobal('Worker', FakeWorker)
  vi.mocked(convertFrame).mockReset()
})

it('transfers resize buffers only after worker startup and returns the encoded blob', async () => {
  const processor = createResizeProcessor('worker source')
  const bytes = new ArrayBuffer(3)
  const result = processor.frame(bytes, 'webp', 2000)
  const worker = FakeWorker.latest
  expect(worker.postMessage).not.toHaveBeenCalled()
  worker.deliver({ kind: 'ready' })
  expect(worker.postMessage).toHaveBeenCalledWith({ kind: 'frame', args: [bytes, 'webp', 2000] }, [
    bytes,
  ])
  const blob = new Blob(['webp'])
  worker.deliver({ kind: 'result', blob })
  expect(await result).toBe(blob)
  expect(convertFrame).not.toHaveBeenCalled()

  const frames = [new ArrayBuffer(1), new ArrayBuffer(2)]
  const gif = processor.gif(frames, 1, 1, 3000, 2000)
  expect(worker.postMessage).toHaveBeenLastCalledWith(
    { kind: 'gif', args: [frames, 1, 1, 3000, 2000] },
    frames,
  )
  worker.deliver({ kind: 'error', message: 'GIF exceeds byte limit', overLimit: true })
  await expect(gif).rejects.toThrow(RangeError)
  processor.stop()
  expect(worker.terminate).toHaveBeenCalledOnce()
})

it('terminates an active resize without retrying it on the UI thread', async () => {
  const processor = createResizeProcessor('worker source')
  const result = processor.frame(new ArrayBuffer(1), 'jpg', null)
  const worker = FakeWorker.latest
  worker.deliver({ kind: 'ready' })
  processor.stop()
  await expect(result).rejects.toHaveProperty('name', 'AbortError')
  expect(worker.terminate).toHaveBeenCalledOnce()
  expect(convertFrame).not.toHaveBeenCalled()
})

it('preserves the original bytes for fallback if the worker cannot start', async () => {
  const blob = new Blob(['jpg'])
  vi.mocked(convertFrame).mockResolvedValue(blob)
  const processor = createResizeProcessor('worker source')
  const bytes = new ArrayBuffer(3)
  const result = processor.frame(bytes, 'jpg', null)
  const worker = FakeWorker.latest
  worker.onerror?.()
  expect(await result).toBe(blob)
  expect(worker.postMessage).not.toHaveBeenCalled()
  expect(worker.terminate).toHaveBeenCalledOnce()
  expect(convertFrame).toHaveBeenCalledWith(new Uint8Array(bytes), 'jpg', null)
})

it('transfers Figma Uint8Array payloads without including bytes outside a view', async () => {
  const processor = createResizeProcessor('worker source')
  const full = Uint8Array.of(1, 2, 3)
  const partial = Uint8Array.of(99, 4, 5, 99).subarray(1, 3)
  const blob = new Blob(['encoded'])
  const result = processor.gif([full, partial], 1, 1, 300, null)
  const worker = FakeWorker.latest
  const moves: number[][] = []
  worker.postMessage.mockImplementation((job, transfer) => {
    const { args } = structuredClone(job, { transfer })
    moves.push(...args[0].map((buffer: ArrayBuffer) => [...new Uint8Array(buffer)]))
    worker.deliver({ kind: 'result', blob })
  })
  worker.deliver({ kind: 'ready' })
  await expect(result).resolves.toBe(blob)
  expect(moves).toEqual([[1, 2, 3], [4, 5]])
  expect(full.byteLength).toBe(0)
  expect(partial.byteLength).toBe(2)

  const raster = Uint8Array.of(6, 7)
  worker.postMessage.mockImplementation((job, transfer) => {
    const { args } = structuredClone(job, { transfer })
    expect([...new Uint8Array(args[0])]).toEqual([6, 7])
    worker.deliver({ kind: 'result', blob })
  })
  await expect(processor.frame(raster, 'png', null)).resolves.toBe(blob)
  expect(raster.byteLength).toBe(0)
  processor.stop()
})
