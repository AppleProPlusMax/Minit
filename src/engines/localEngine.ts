import { detectImageFormat } from '../utils/format'
import {
  MAX_LOCAL_FILE_SIZE_BYTES,
  MAX_SVG_FILE_SIZE_BYTES,
} from '../utils/security'
import type { WorkerRequest, WorkerResponse } from '../workers/image.worker'
import type {
  CompressionEngine,
  CompressionOptions,
  CompressionResult,
  ProgressCallback,
} from './types'

interface QueuedJob {
  runId: number
  taskId: string
  file: File
  options: CompressionOptions
  onProgress: ProgressCallback
  signal?: AbortSignal
  resolve: (result: CompressionResult) => void
  reject: (err: Error) => void
  abortHandler?: () => void
}

interface WorkerSlot {
  worker: Worker
  busy: boolean
  postedToWorker: boolean
  activeJob: QueuedJob | null
  idleTimer: number | null
}

/** 多余空闲 Worker 存活时长（60 秒后回收以释放 WASM 堆内存，保留 1 个热 Worker 保证秒开） */
const WORKER_IDLE_TIMEOUT_MS = 60_000

export class LocalWorkerEngine implements CompressionEngine {
  readonly mode = 'local' as const
  private readonly maxConcurrency: number
  private readonly slots: WorkerSlot[] = []
  private readonly queue: QueuedJob[] = []
  private nextRunId = 0

  constructor(maxConcurrency?: number) {
    const cores = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 4 : 4
    this.maxConcurrency = maxConcurrency ?? Math.min(4, Math.max(2, cores - 1))
  }

  canHandle(file: File): boolean {
    return detectImageFormat(file) !== null
  }

  compress(
    taskId: string,
    file: File,
    options: CompressionOptions,
    onProgress: ProgressCallback,
    signal?: AbortSignal
  ): Promise<CompressionResult> {
    if (signal?.aborted) {
      return Promise.reject(new DOMException('任务已取消', 'AbortError'))
    }

    return new Promise<CompressionResult>((resolve, reject) => {
      this.nextRunId += 1
      const job: QueuedJob = {
        runId: this.nextRunId,
        taskId,
        file,
        options,
        onProgress,
        signal,
        resolve,
        reject,
      }

      if (signal) {
        const abortHandler = () => {
          this.cancelJob(job)
        }
        job.abortHandler = abortHandler
        signal.addEventListener('abort', abortHandler, { once: true })
      }

      this.queue.push(job)
      this.dispatch()
    })
  }

  private createSlot(): WorkerSlot {
    const worker = new Worker(
      new URL('../workers/image.worker.ts', import.meta.url),
      { type: 'module' }
    )

    const slot: WorkerSlot = {
      worker,
      busy: false,
      postedToWorker: false,
      activeJob: null,
      idleTimer: null,
    }

    worker.onmessage = (event: MessageEvent<WorkerResponse>) => {
      const data = event.data
      const job = slot.activeJob
      // 同时校验 runId 与 taskId，彻底杜绝同一任务连续重压时的旧消息串台
      if (!job || job.runId !== data.runId || job.taskId !== data.taskId) return

      if (data.type === 'progress') {
        job.onProgress(data.progress, data.stage)
        return
      }

      this.cleanupJobListener(job)
      slot.activeJob = null
      slot.busy = false
      slot.postedToWorker = false

      if (data.type === 'done') {
        const blob = new Blob([data.buffer], { type: data.mimeType })
        const thumbnailBlob =
          data.thumbnailBuffer && data.thumbnailMimeType
            ? new Blob([data.thumbnailBuffer], { type: data.thumbnailMimeType })
            : undefined
        job.resolve({
          blob,
          thumbnailBlob,
          outputFormat: data.outputFormat,
          mimeType: data.mimeType,
          outputExtension: data.outputExtension,
          originalSize: data.originalSize,
          compressedSize: data.compressedSize,
          originalWidth: data.originalWidth,
          originalHeight: data.originalHeight,
          width: data.width,
          height: data.height,
          keptOriginal: data.keptOriginal,
          sanitized: data.sanitized,
          durationMs: data.durationMs,
          executionMode: 'local',
        })
      } else if (data.type === 'error') {
        job.reject(new Error(data.error))
      }

      this.scheduleIdleReclaim(slot)
      this.dispatch()
    }

    worker.onerror = (event) => {
      const job = slot.activeJob
      this.terminateAndRemoveSlot(slot)
      if (job) {
        this.cleanupJobListener(job)
        job.reject(new Error(event.message || '本地压缩线程异常退出'))
      }
      this.dispatch()
    }

    this.slots.push(slot)
    return slot
  }

  private dispatch() {
    while (this.queue.length > 0) {
      let idleSlot = this.slots.find((s) => !s.busy)
      if (!idleSlot && this.slots.length < this.maxConcurrency) {
        idleSlot = this.createSlot()
      }
      if (!idleSlot) return

      const job = this.queue.shift()
      if (!job) return

      if (job.signal?.aborted) {
        this.cleanupJobListener(job)
        job.reject(new DOMException('任务已取消', 'AbortError'))
        continue
      }

      void this.runJobOnSlot(idleSlot, job)
    }
  }

  private async runJobOnSlot(slot: WorkerSlot, job: QueuedJob) {
    this.clearIdleTimer(slot)
    slot.busy = true
    slot.postedToWorker = false
    slot.activeJob = job

    try {
      const sourceFormat = detectImageFormat(job.file)
      if (!sourceFormat) {
        throw new Error('不支持的文件格式，请上传 JPG / PNG / WebP / AVIF / SVG 图片')
      }

      // 在读取 ArrayBuffer 进内存之前前置校验体积上限，彻底防止拖入数百 MB 巨型文件导致标签页 OOM
      if (job.file.size === 0) {
        throw new Error('文件为空（0 B），无法压缩')
      }
      if (sourceFormat === 'svg' && job.file.size > MAX_SVG_FILE_SIZE_BYTES) {
        throw new Error('SVG 文件超过 5 MB 本地安全上限，请先精简后再试')
      }
      if (job.file.size > MAX_LOCAL_FILE_SIZE_BYTES) {
        throw new Error('单文件超过 50 MB 本地处理上限，请拆分或等待 Phase 2 云端队列')
      }

      job.onProgress(5, '读取本地文件...')
      const fileBuffer = await job.file.arrayBuffer()

      if (job.signal?.aborted || slot.activeJob !== job) {
        return
      }

      const payload: WorkerRequest = {
        runId: job.runId,
        taskId: job.taskId,
        fileBuffer,
        fileName: job.file.name,
        mimeType: job.file.type,
        sourceFormat,
        options: job.options,
      }

      slot.postedToWorker = true
      slot.worker.postMessage(payload, [fileBuffer])
    } catch (err) {
      if (slot.activeJob === job) {
        this.cleanupJobListener(job)
        slot.activeJob = null
        slot.busy = false
        slot.postedToWorker = false
        job.reject(err instanceof Error ? err : new Error('读取文件失败'))
        this.dispatch()
      }
    }
  }

  private cancelJob(job: QueuedJob) {
    const queueIdx = this.queue.indexOf(job)
    if (queueIdx >= 0) {
      this.queue.splice(queueIdx, 1)
      this.cleanupJobListener(job)
      job.reject(new DOMException('任务已取消', 'AbortError'))
      return
    }

    const activeSlot = this.slots.find((s) => s.activeJob === job)
    if (activeSlot) {
      this.cleanupJobListener(job)
      if (activeSlot.postedToWorker) {
        // 已派发到 Worker 计算中，需终止该 Worker 以立刻释放 CPU
        this.terminateAndRemoveSlot(activeSlot)
      } else {
        // 尚在主线程读取 arrayBuffer 阶段，复用 Worker 避免重复加载 WASM
        activeSlot.activeJob = null
        activeSlot.busy = false
        this.scheduleIdleReclaim(activeSlot)
      }
      job.reject(new DOMException('任务已取消', 'AbortError'))
      this.dispatch()
    }
  }

  private clearIdleTimer(slot: WorkerSlot) {
    if (slot.idleTimer !== null) {
      window.clearTimeout(slot.idleTimer)
      slot.idleTimer = null
    }
  }

  private scheduleIdleReclaim(slot: WorkerSlot) {
    this.clearIdleTimer(slot)
    if (typeof window === 'undefined') return
    slot.idleTimer = window.setTimeout(() => {
      slot.idleTimer = null
      // 保留至少 1 个热 Worker，回收多余空闲 Worker 释放 WASM 内存
      if (!slot.busy && this.queue.length === 0 && this.slots.length > 1) {
        this.terminateAndRemoveSlot(slot)
      }
    }, WORKER_IDLE_TIMEOUT_MS)
  }

  private terminateAndRemoveSlot(slot: WorkerSlot) {
    this.clearIdleTimer(slot)
    slot.worker.terminate()
    slot.activeJob = null
    slot.busy = false
    slot.postedToWorker = false
    const idx = this.slots.indexOf(slot)
    if (idx >= 0) {
      this.slots.splice(idx, 1)
    }
  }

  private cleanupJobListener(job: QueuedJob) {
    if (job.signal && job.abortHandler) {
      job.signal.removeEventListener('abort', job.abortHandler)
      job.abortHandler = undefined
    }
  }

  dispose() {
    for (const slot of [...this.slots]) {
      this.clearIdleTimer(slot)
      slot.worker.terminate()
    }
    this.slots.length = 0
    for (const job of this.queue.splice(0)) {
      this.cleanupJobListener(job)
      job.reject(new DOMException('引擎已销毁', 'AbortError'))
    }
  }
}
