import { convertFrame } from './compression'
import { assembleGif } from './gif'
import type { ResizeJob, ResizeReply } from './resize-processor'

const worker = self as unknown as Pick<Worker, 'onmessage'> & {
  postMessage: (reply: ResizeReply) => void
}

if (typeof OffscreenCanvas === 'undefined' || typeof createImageBitmap === 'undefined') {
  throw new Error('Worker image processing is not supported')
}

worker.onmessage = async ({ data }: MessageEvent<ResizeJob>) => {
  try {
    const blob =
      data.kind === 'gif'
        ? await assembleGif(...data.args)
        : await convertFrame(new Uint8Array(data.args[0]), data.args[1], data.args[2])
    worker.postMessage({ kind: 'result', blob })
  } catch (error) {
    worker.postMessage({
      kind: 'error',
      message: error instanceof Error ? error.message : String(error),
      overLimit: error instanceof RangeError,
    })
  }
}
worker.postMessage({ kind: 'ready' })
