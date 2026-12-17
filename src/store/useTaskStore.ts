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

export interface NoticeMessage {
  id: number
  tone: 'info' | 'warning' | 'success'
  text: string
}

/** 列表图片数量 <= 该阈值时，调整参数后自动防抖重压，免去手动二次确认 */
export const AUTO_RECOMPRESS_LIMIT = 20

interface UpdateOptionsMeta {
  /** 是否延迟防抖再触发自动重压（滑块/输入框场景用 true，按钮点击用 false） */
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

const activeControllers = new Map<string, AbortController>()
let taskCounter = 0
let noticeTimer: number | null = null
let autoRecompressTimer: number | null = null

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
  const clearAutoTimer = () => {
    if (autoRecompressTimer !== null) {
      window.clearTimeout(autoRecompressTimer)
      autoRecompressTimer = null
    }
  }

  const runCompression = (taskId: string, file: File, options: CompressionOptions) => {
    const prevController = activeControllers.get(taskId)
    if (prevController) {
      prevController.abort()
    }

    const controller = new AbortController()
    activeControllers.set(taskId, controller)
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
          if (activeControllers.get(taskId) !== controller) return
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
        controller.signal
      )
      .then((result) => {
        if (activeControllers.get(taskId) !== controller) return
        activeControllers.delete(taskId)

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
        if (activeControllers.get(taskId) !== controller) return
        activeControllers.delete(taskId)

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

  const scheduleRecompressAfterOptionChange = (debounce: boolean) => {
    clearAutoTimer()
    const { tasks } = get()
    if (tasks.length === 0) return

    if (tasks.length > AUTO_RECOMPRESS_LIMIT) {
      set({ optionsDirty: true })
      return
    }

    set({ optionsDirty: false })
    if (debounce) {
      autoRecompressTimer = window.setTimeout(() => {
        autoRecompressTimer = null
        get().recompressAll(true)
      }, 320)
    } else {
      get().recompressAll(true)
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
        // 如果之前有挂起的参数防抖重压定时器，先清掉并对旧任务立刻重压，避免打断刚加入的新任务
        const hadPendingAutoRecompress = autoRecompressTimer !== null
        const prevTasks = hadPendingAutoRecompress ? get().tasks : []
        if (hadPendingAutoRecompress) {
          clearAutoTimer()
        }

        set((state) => ({
          tasks: [...accepted, ...state.tasks],
        }))

        for (const task of accepted) {
          runCompression(task.id, task.file, { ...currentOptions })
        }
        if (hadPendingAutoRecompress && prevTasks.length > 0) {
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
      clearAutoTimer()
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
      const controller = activeControllers.get(taskId)
      if (controller) {
        controller.abort()
      }
    },

    removeTask: (taskId) => {
      const controller = activeControllers.get(taskId)
      if (controller) {
        controller.abort()
        activeControllers.delete(taskId)
      }

      set((state) => {
        const target = state.tasks.find((t) => t.id === taskId)
        if (target) revokeTaskUrls(target, true)
        const nextTasks = state.tasks.filter((t) => t.id !== taskId)
        return {
          tasks: nextTasks,
          optionsDirty: nextTasks.length === 0 ? false : state.optionsDirty,
          compareTaskId: state.compareTaskId === taskId ? null : state.compareTaskId,
        }
      })
    },

    clearTasks: () => {
      clearAutoTimer()
      for (const controller of activeControllers.values()) {
        controller.abort()
      }
      activeControllers.clear()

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
