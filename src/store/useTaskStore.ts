import { create } from 'zustand'
import { engineRouter } from '../engines/router'
import {
  DEFAULT_COMPRESSION_OPTIONS,
  PRESET_CONFIGS,
  type CompressionOptions,
  type ImageTask,
  type PresetKey,
} from '../engines/types'
import { detectImageFormat } from '../utils/format'
import { debounce, throttle } from '../utils/timing'

export interface NoticeMessage {
  id: number
  tone: 'info' | 'warning' | 'success'
  text: string
}

/** 列表图片数量 <= 该阈值时，调整参数后自动防抖重压，免去手动二次确认 */
export const AUTO_RECOMPRESS_LIMIT = 20

/** 高频滑块/输入框防抖延迟 */
const INPUT_DEBOUNCE_MS = 350
/** 预设/格式/开关连续点选合并防抖延迟（单次无感，连点自动合并为一次重压） */
const ACTION_DEBOUNCE_MS = 150
/** 单个任务进度回调最小更新间隔（兼容未来 Phase 2 SSE 流式高频进度） */
const PROGRESS_THROTTLE_MS = 80

interface UpdateOptionsMeta {
  /** 是否属于连续高频输入（滑块/数字框走 350ms 防抖；按钮切换走 150ms 合并防抖） */
  debounce?: boolean
}

interface TaskStoreState {
  tasks: ImageTask[]
  options: CompressionOptions
  /** 仅在列表超过自动重压阈值时标记为待手动应用 */
  optionsDirty: boolean
  /** 下载文件名是否追加 .minit 后缀 */
  appendFilenameSuffix: boolean
  /** 当前正在对比预览的任务 ID */
  compareTaskId: string | null
  notice: NoticeMessage | null

  // Actions
  addFiles: (files: File[]) => void
  updateOptions: (
    patch: Partial<CompressionOptions>,
    meta?: UpdateOptionsMeta
  ) => void
  applyPreset: (preset: Exclude<PresetKey, 'custom'>) => void
  setAppendFilenameSuffix: (val: boolean) => void
  recompressTask: (taskId: string, overrideOptions?: CompressionOptions) => void
  recompressAll: (silent?: boolean) => void
  cancelTask: (taskId: string) => void
  removeTask: (taskId: string) => void
  clearTasks: () => void
  openCompare: (taskId: string) => void
  stepCompare: (delta: -1 | 1) => void
  closeCompare: () => void
  showNotice: (tone: NoticeMessage['tone'], text: string) => void
  clearNotice: () => void
}

interface ActiveRunEntry {
  controller: AbortController
  cancelProgress: () => void
}

const activeRuns = new Map<string, ActiveRunEntry>()
let taskCounter = 0
let noticeTimer: number | null = null

function createTaskId(): string {
  taskCounter += 1
  return `task-${Date.now()}-${taskCounter}`
}

function revokeTaskUrls(task: ImageTask, includeOriginal = true) {
  if (task.compressedUrl) {
    URL.revokeObjectURL(task.compressedUrl)
  }
  if (task.thumbnailUrl) {
    URL.revokeObjectURL(task.thumbnailUrl)
  }
  if (includeOriginal && task.originalUrl) {
    URL.revokeObjectURL(task.originalUrl)
  }
}

export const useTaskStore = create<TaskStoreState>((set, get) => {
  let hasPendingAutoRecompress = false

  const executeAutoRecompress = () => {
    hasPendingAutoRecompress = false
    get().recompressAll(true)
  }

  const debouncedInputRecompress = debounce(executeAutoRecompress, INPUT_DEBOUNCE_MS)
  const debouncedActionRecompress = debounce(executeAutoRecompress, ACTION_DEBOUNCE_MS)

  const clearAutoDebounce = () => {
    debouncedInputRecompress.cancel()
    debouncedActionRecompress.cancel()
    hasPendingAutoRecompress = false
  }

  const runCompression = (taskId: string, file: File, options: CompressionOptions) => {
    const prevRun = activeRuns.get(taskId)
    if (prevRun) {
      prevRun.cancelProgress()
      prevRun.controller.abort()
    }

    const controller = new AbortController()
    const throttledProgress = throttle(
      (progress: number, stage?: string) => {
        if (activeRuns.get(taskId)?.controller !== controller) return
        set((state) => ({
          tasks: state.tasks.map((t) =>
            t.id === taskId
              ? {
                  ...t,
                  status: 'processing',
                  progress,
                  stage,
                }
              : t
          ),
        }))
      },
      PROGRESS_THROTTLE_MS,
      { leading: true, trailing: true }
    )

    activeRuns.set(taskId, {
      controller,
      cancelProgress: throttledProgress.cancel,
    })

    const executionMode = engineRouter.predictMode(file, options)

    set((state) => ({
      tasks: state.tasks.map((task) => {
        if (task.id !== taskId) return task
        if (task.compressedUrl) {
          URL.revokeObjectURL(task.compressedUrl)
        }
        return {
          ...task,
          status: 'queued',
          progress: 0,
          stage: '等待队列调度...',
          executionMode,
          appliedOptions: { ...options },
          result: undefined,
          compressedUrl: undefined,
          error: undefined,
        }
      }),
    }))

    void engineRouter
      .compress(
        taskId,
        file,
        options,
        (progress, stage) => {
          if (activeRuns.get(taskId)?.controller !== controller) return
          throttledProgress(progress, stage)
        },
        controller.signal
      )
      .then((result) => {
        if (activeRuns.get(taskId)?.controller !== controller) return
        throttledProgress.cancel()
        activeRuns.delete(taskId)

        const compressedUrl = URL.createObjectURL(result.blob)
        const thumbnailUrl = result.thumbnailBlob
          ? URL.createObjectURL(result.thumbnailBlob)
          : undefined
        set((state) => {
          const exists = state.tasks.some((t) => t.id === taskId)
          if (!exists) {
            URL.revokeObjectURL(compressedUrl)
            if (thumbnailUrl) URL.revokeObjectURL(thumbnailUrl)
            return state
          }
          return {
            tasks: state.tasks.map((t) => {
              if (t.id !== taskId) return t
              if (t.thumbnailUrl && thumbnailUrl) {
                URL.revokeObjectURL(t.thumbnailUrl)
              }
              return {
                ...t,
                status: 'done',
                progress: 100,
                stage: '完成',
                result,
                compressedUrl,
                thumbnailUrl: thumbnailUrl ?? t.thumbnailUrl,
                error: undefined,
              }
            }),
          }
        })
      })
      .catch((err: unknown) => {
        if (activeRuns.get(taskId)?.controller !== controller) return
        throttledProgress.cancel()
        activeRuns.delete(taskId)

        const isAbort =
          err instanceof DOMException && err.name === 'AbortError'

        set((state) => ({
          tasks: state.tasks.map((t) =>
            t.id === taskId
              ? {
                  ...t,
                  status: isAbort ? 'cancelled' : 'error',
                  progress: 0,
                  stage: undefined,
                  error: isAbort
                    ? '已取消'
                    : err instanceof Error
                      ? err.message
                      : '压缩失败',
                }
              : t
          ),
        }))
      })
  }

  const scheduleRecompressAfterOptionChange = (isContinuousInput: boolean) => {
    clearAutoDebounce()
    const { tasks } = get()
    if (tasks.length === 0) return

    if (tasks.length > AUTO_RECOMPRESS_LIMIT) {
      set({ optionsDirty: true })
      return
    }

    set({ optionsDirty: false })
    hasPendingAutoRecompress = true
    if (isContinuousInput) {
      debouncedInputRecompress()
    } else {
      debouncedActionRecompress()
    }
  }

  return {
    tasks: [],
    options: { ...DEFAULT_COMPRESSION_OPTIONS },
    optionsDirty: false,
    appendFilenameSuffix: false,
    compareTaskId: null,
    notice: null,

    addFiles: (files) => {
      if (files.length === 0) return

      const currentOptions = get().options
      const accepted: ImageTask[] = []
      let skipped = 0

      for (const file of files) {
        const format = detectImageFormat(file)
        if (!format) {
          skipped += 1
          continue
        }

        const id = createTaskId()
        const task: ImageTask = {
          id,
          file,
          name: file.name,
          sourceFormat: format,
          originalSize: file.size,
          originalUrl: URL.createObjectURL(file),
          status: 'queued',
          progress: 0,
          stage: '等待队列调度...',
          executionMode: engineRouter.predictMode(file, currentOptions),
          appliedOptions: { ...currentOptions },
          createdAt: Date.now(),
        }
        accepted.push(task)
      }

      if (accepted.length > 0) {
        // 如果之前有挂起的参数防抖重压，立即清掉并对旧任务执行一次，避免打断刚加入的新任务
        const hadPendingAuto = hasPendingAutoRecompress
        const prevTasks = hadPendingAuto ? get().tasks : []
        if (hadPendingAuto) {
          clearAutoDebounce()
        }

        set((state) => ({
          tasks: [...accepted, ...state.tasks],
        }))

        for (const task of accepted) {
          runCompression(task.id, task.file, { ...currentOptions })
        }
        if (hadPendingAuto && prevTasks.length > 0) {
          for (const oldTask of prevTasks) {
            runCompression(oldTask.id, oldTask.file, { ...currentOptions })
          }
        }
      }

      if (skipped > 0) {
        get().showNotice(
          'warning',
          accepted.length > 0
            ? `已添加 ${accepted.length} 张图片，忽略 ${skipped} 个不支持格式的文件`
            : `所选的 ${skipped} 个文件暂不支持，请上传 JPG / PNG / WebP / AVIF / SVG`
        )
      }
    },

    updateOptions: (patch, meta) => {
      set((state) => {
        const nextOptions: CompressionOptions = {
          ...state.options,
          ...patch,
        }
        if (patch.quality !== undefined && patch.preset === undefined) {
          const matchedPreset = (
            Object.keys(PRESET_CONFIGS) as Array<Exclude<PresetKey, 'custom'>>
          ).find((key) => PRESET_CONFIGS[key].quality === patch.quality)
          nextOptions.preset = matchedPreset ?? 'custom'
        }
        return {
          options: nextOptions,
        }
      })

      scheduleRecompressAfterOptionChange(Boolean(meta?.debounce))
    },

    applyPreset: (preset) => {
      const quality = PRESET_CONFIGS[preset].quality
      set((state) => ({
        options: {
          ...state.options,
          preset,
          quality,
        },
      }))
      scheduleRecompressAfterOptionChange(false)
    },

    setAppendFilenameSuffix: (val) => {
      set({ appendFilenameSuffix: val })
    },

    recompressTask: (taskId, overrideOptions) => {
      const task = get().tasks.find((t) => t.id === taskId)
      if (!task) return
      const opts = overrideOptions ? { ...overrideOptions } : { ...get().options }
      runCompression(task.id, task.file, opts)
    },

    recompressAll: (silent = false) => {
      clearAutoDebounce()
      const { tasks, options } = get()
      if (tasks.length === 0) return
      set({ optionsDirty: false })
      for (const task of tasks) {
        runCompression(task.id, task.file, { ...options })
      }
      if (!silent) {
        get().showNotice('info', `正在以当前参数重新压缩 ${tasks.length} 张图片`)
      }
    },

    cancelTask: (taskId) => {
      const run = activeRuns.get(taskId)
      if (run) {
        run.cancelProgress()
        run.controller.abort()
      }
    },

    removeTask: (taskId) => {
      const run = activeRuns.get(taskId)
      if (run) {
        run.cancelProgress()
        run.controller.abort()
        activeRuns.delete(taskId)
      }

      set((state) => {
        const target = state.tasks.find((t) => t.id === taskId)
        if (target) revokeTaskUrls(target, true)
        const nextTasks = state.tasks.filter((t) => t.id !== taskId)
        if (nextTasks.length === 0) {
          clearAutoDebounce()
        }
        return {
          tasks: nextTasks,
          optionsDirty: nextTasks.length === 0 ? false : state.optionsDirty,
          compareTaskId: state.compareTaskId === taskId ? null : state.compareTaskId,
        }
      })
    },

    clearTasks: () => {
      clearAutoDebounce()
      for (const run of activeRuns.values()) {
        run.cancelProgress()
        run.controller.abort()
      }
      activeRuns.clear()

      const { tasks } = get()
      for (const task of tasks) {
        revokeTaskUrls(task, true)
      }

      set({
        tasks: [],
        optionsDirty: false,
        compareTaskId: null,
      })
    },

    openCompare: (taskId) => set({ compareTaskId: taskId }),

    stepCompare: (delta) => {
      const { tasks, compareTaskId } = get()
      if (!compareTaskId) return
      const comparable = tasks.filter((t) => t.status === 'done' || t.id === compareTaskId)
      if (comparable.length <= 1) return
      const idx = comparable.findIndex((t) => t.id === compareTaskId)
      if (idx < 0) return
      const nextIdx = (idx + delta + comparable.length) % comparable.length
      set({ compareTaskId: comparable[nextIdx].id })
    },

    closeCompare: () => set({ compareTaskId: null }),

    showNotice: (tone, text) => {
      if (noticeTimer !== null) {
        window.clearTimeout(noticeTimer)
      }
      const id = Date.now()
      set({ notice: { id, tone, text } })
      noticeTimer = window.setTimeout(() => {
        set((state) => (state.notice?.id === id ? { notice: null } : state))
      }, 3600)
    },

    clearNotice: () => {
      if (noticeTimer !== null) {
        window.clearTimeout(noticeTimer)
        noticeTimer = null
      }
      set({ notice: null })
    },
  }
})
