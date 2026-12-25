import { convertFrame } from './compression'
import { assembleGif } from './gif'

import workerSource from './resize-worker-source'

/** Raster data that may be a buffer or a sliced view. */
export type ResizeBytes = ArrayBuffer | Uint8Array

/** Payloads for the worker's still image and GIF encoding operations. */
export type ResizeJob =
  | { kind: 'frame'; args: [ArrayBuffer, string, number | null] }
  | { kind: 'gif'; args: Parameters<typeof assembleGif> }

/** Worker handshake or terminal result for the active job. */
export type ResizeReply =
  | { kind: 'ready' }
  | { kind: 'result'; blob: Blob }
  | { kind: 'error'; message: string; overLimit: boolean }

/**
 * Returns the transferable bytes of a Figma image without including data outside its view.
 * @param bytes
 */
function transferableBytes(bytes: ResizeBytes): ArrayBuffer {
  if (!ArrayBuffer.isView(bytes)) return bytes
  const { buffer, byteOffset, byteLength } = bytes
  if (buffer instanceof ArrayBuffer && byteOffset === 0 && byteLength === buffer.byteLength) {
    return buffer
  }
  return new Uint8Array(bytes).buffer
}

/**
 * Runs the same codecs directly when the host cannot start a worker.
 * @param job
 */
function encodeResize(job: ResizeJob): Promise<Blob> {
  if (job.kind === 'gif') return assembleGif(...job.args)
  const [bytes, format, limit] = job.args
  return convertFrame(new Uint8Array(bytes), format, limit)
}

/**
 * Creates a reusable worker for the export protocol's one in-flight resize.
 * @param source
 */
export function createResizeProcessor(source = workerSource) {
  let worker: Worker | undefined
  let ready = false
  let useWorker = !!source && typeof Worker !== 'undefined'
  let pending:
    { job: ResizeJob; resolve: (blob: Blob) => void; reject: (error: Error) => void } | undefined

  /**
   * Ends the worker and rejects an unfinished job unless it can safely fall back.
   * @param error
   * @param fallback
   */
  function close(error: Error, fallback = false): void {
    worker?.terminate()
    worker = undefined
    ready = false
    const active = pending
    pending = undefined
    if (active) {
      if (fallback) encodeResize(active.job).then(active.resolve, active.reject)
      else active.reject(error)
    }
  }

  /** Transfers bytes only after the worker confirms it can run. */
  function send(): void {
    if (!worker || !pending) return
    const { job } = pending
    try {
      worker.postMessage(job, job.kind === 'gif' ? job.args[0] : [job.args[0]])
    } catch (error) {
      close(error instanceof Error ? error : new Error(String(error)))
    }
  }

  /**
   * Starts the worker on demand and dispatches one resize.
   * @param job
   */
  function run(job: ResizeJob): Promise<Blob> {
    if (!useWorker) return encodeResize(job)
    if (pending) return Promise.reject(new Error('A resize is already in progress'))
    return new Promise((resolve, reject) => {
      pending = { job, resolve, reject }
      if (worker) {
        if (ready) send()
        return
      }
      let url: string | undefined
      try {
        url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }))
        const activeWorker = new Worker(url)
        worker = activeWorker
        activeWorker.onmessage = ({ data }: MessageEvent<ResizeReply>) => {
          if (worker !== activeWorker) return
          if (data.kind === 'ready') {
            ready = true
            send()
            return
          }
          const active = pending
          pending = undefined
          if (data.kind === 'result') active?.resolve(data.blob)
          else
            active?.reject(data.overLimit ? new RangeError(data.message) : new Error(data.message))
        }
        activeWorker.onerror = () => {
          if (worker !== activeWorker) return
          const startupFailed = !ready
          if (startupFailed) useWorker = false
          close(new Error('Resize worker failed'), startupFailed)
        }
        activeWorker.onmessageerror = () => close(new Error('Invalid resize worker message'))
      } catch {
        useWorker = false
        close(new Error('Cannot start resize worker'), true)
      } finally {
        if (url) URL.revokeObjectURL(url)
      }
    })
  }

  return {
    frame: (bytes: ResizeBytes, format: string, limit: number | null) =>
      run({ kind: 'frame', args: [transferableBytes(bytes), format, limit] }),
    gif: (frames: ResizeBytes[], ...settings: [number, number, number, number | null]) =>
      run({ kind: 'gif', args: [frames.map(transferableBytes), ...settings] }),
    stop: () => close(new DOMException('Resize stopped', 'AbortError')),
  }
}
