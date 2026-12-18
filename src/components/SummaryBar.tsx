import { useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertCircle,
  Archive,
  ArrowRight,
  Download,
  Loader2,
  Plus,
  RefreshCw,
  Trash2,
} from 'lucide-react'
import { useTaskStore } from '../store/useTaskStore'
import { downloadSingleTask, downloadTasksAsZip } from '../utils/download'
import { calcSavingsPercent, formatBytes } from '../utils/format'
import { throttle } from '../utils/timing'

export function SummaryBar() {
  const tasks = useTaskStore((s) => s.tasks)
  const optionsDirty = useTaskStore((s) => s.optionsDirty)
  const appendSuffix = useTaskStore((s) => s.appendFilenameSuffix)
  const addFiles = useTaskStore((s) => s.addFiles)
  const recompressAll = useTaskStore((s) => s.recompressAll)
  const clearTasks = useTaskStore((s) => s.clearTasks)
  const showNotice = useTaskStore((s) => s.showNotice)

  const inputRef = useRef<HTMLInputElement>(null)
  const [zipping, setZipping] = useState(false)

  // 批量重压与单张导出按钮防连击节流
  const throttledRecompressAll = useMemo(
    () =>
      throttle(() => recompressAll(), 450, {
        leading: true,
        trailing: false,
      }),
    [recompressAll]
  )

  const throttledSingleDownload = useMemo(
    () =>
      throttle(
        (targetTask: (typeof tasks)[number], suffix: boolean) => {
          downloadSingleTask(targetTask, suffix)
          showNotice('success', '已开始下载瘦身后的图片')
        },
        600,
        { leading: true, trailing: false }
      ),
    [showNotice]
  )

  useEffect(() => {
    return () => {
      throttledRecompressAll.cancel()
      throttledSingleDownload.cancel()
    }
  }, [throttledRecompressAll, throttledSingleDownload])

  const doneTasks = tasks.filter((t) => t.status === 'done' && t.result)
  const activeCount = tasks.filter(
    (t) => t.status === 'queued' || t.status === 'processing'
  ).length
  const failedOrCancelledCount = tasks.filter(
    (t) => t.status === 'error' || t.status === 'cancelled'
  ).length

  const totalOriginal = doneTasks.reduce((sum, t) => sum + t.originalSize, 0)
  const totalCompressed = doneTasks.reduce(
    (sum, t) => sum + (t.result?.compressedSize ?? t.originalSize),
    0
  )
  const deltaBytes = totalOriginal - totalCompressed
  const savedPercent = calcSavingsPercent(totalOriginal, totalCompressed)

  const handleBatchDownload = async () => {
    if (doneTasks.length === 0 || zipping) return
    if (doneTasks.length === 1) {
      throttledSingleDownload(doneTasks[0], appendSuffix)
      return
    }
    try {
      setZipping(true)
      const count = await downloadTasksAsZip(tasks, appendSuffix)
      showNotice('success', `已打包下载 ${count} 张瘦身图片`)
    } catch {
      showNotice('warning', 'ZIP 打包失败，请尝试逐张下载')
    } finally {
      setZipping(false)
    }
  }

  return (
    <div className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-200/80 bg-white p-4 shadow-2xs sm:flex-row sm:items-center sm:px-5 dark:border-slate-800/80 dark:bg-slate-900/90">
      <input
        ref={inputRef}
        type="file"
        multiple
        accept="image/jpeg,image/png,image/webp,image/avif,image/svg+xml,.jpg,.jpeg,.png,.webp,.avif,.svg"
        onChange={(e) => {
          const files = Array.from(e.target.files || [])
          if (files.length > 0) addFiles(files)
          e.target.value = ''
        }}
        className="hidden"
      />

      {/* 左侧：一目了然的瘦身成果 */}
      <div className="min-w-0">
        {doneTasks.length > 0 ? (
          <>
            <div className="flex flex-wrap items-center gap-2">
              {deltaBytes > 0 ? (
                <>
                  <span className="text-base font-extrabold tracking-tight text-slate-900 sm:text-lg dark:text-white">
                    已瘦身 {formatBytes(deltaBytes)}
                  </span>
                  <span className="inline-flex items-center rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-bold text-emerald-700 dark:bg-emerald-950/80 dark:text-emerald-300">
                    {savedPercent > 0 ? `-${savedPercent}%` : '-<1%'}
                  </span>
                </>
              ) : deltaBytes < 0 ? (
                <>
                  <span className="text-base font-bold tracking-tight text-slate-900 sm:text-lg dark:text-white">
                    体积增加 {formatBytes(Math.abs(deltaBytes))}
                  </span>
                  <span className="inline-flex items-center rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-bold text-amber-700 dark:bg-amber-950/80 dark:text-amber-300">
                    {Math.abs(savedPercent) > 0
                      ? `+${Math.abs(savedPercent)}%`
                      : '+<1%'}
                  </span>
                </>
              ) : (
                <span className="text-base font-bold text-slate-900 dark:text-white">
                  全部图片均已最优
                </span>
              )}
              {activeCount > 0 && (
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-700 dark:bg-amber-950/60 dark:text-amber-300">
                  <Loader2 className="h-3 w-3 animate-spin" />
                  还有 {activeCount} 张处理中
                </span>
              )}
            </div>

            <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
              <span>
                共 <strong className="text-slate-700 dark:text-slate-200">{doneTasks.length}</strong>/{tasks.length} 张
              </span>
              <span className="text-slate-300 dark:text-slate-700">·</span>
              <span className="line-through decoration-slate-300 dark:decoration-slate-600">
                {formatBytes(totalOriginal)}
              </span>
              <ArrowRight className="h-3 w-3 text-slate-400" />
              <span className="font-semibold text-slate-700 dark:text-slate-200">
                {formatBytes(totalCompressed)}
              </span>
            </div>
          </>
        ) : activeCount > 0 ? (
          <div className="flex items-center gap-2 text-sm font-medium text-slate-600 dark:text-slate-300">
            <Loader2 className="h-4 w-4 animate-spin text-emerald-500" />
            <span>正在本地并发瘦身 {activeCount} 张图片...</span>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-2 text-sm font-medium text-rose-600 dark:text-rose-400">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{failedOrCancelledCount} 张图片未完成压缩，可检查文件或点击重试</span>
          </div>
        )}
      </div>

      {/* 右侧：主次分明的操作区 */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition hover:border-slate-300 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-200 dark:hover:bg-slate-800"
        >
          <Plus className="h-3.5 w-3.5" />
          添加
        </button>

        {!optionsDirty && doneTasks.length === 0 && activeCount === 0 && tasks.length > 0 && (
          <button
            type="button"
            onClick={() => throttledRecompressAll()}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition hover:border-slate-300 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            全部重试
          </button>
        )}

        {optionsDirty && (
          <button
            type="button"
            onClick={() => throttledRecompressAll()}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-800 shadow-xs transition hover:bg-amber-100 dark:border-amber-700/70 dark:bg-amber-950/60 dark:text-amber-300 dark:hover:bg-amber-950"
          >
            <RefreshCw className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />
            应用参数重压
          </button>
        )}

        <button
          type="button"
          onClick={clearTasks}
          title="清空列表"
          className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-500 transition hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-400 dark:hover:border-rose-900/70 dark:hover:bg-rose-950/50 dark:hover:text-rose-400"
        >
          <Trash2 className="h-3.5 w-3.5" />
          <span>清空</span>
        </button>

        <button
          type="button"
          disabled={doneTasks.length === 0 || zipping}
          onClick={handleBatchDownload}
          className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white shadow-sm shadow-emerald-600/20 transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-emerald-500 dark:text-slate-950 dark:hover:bg-emerald-400"
        >
          {zipping ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : doneTasks.length > 1 ? (
            <Archive className="h-3.5 w-3.5" />
          ) : (
            <Download className="h-3.5 w-3.5" />
          )}
          {doneTasks.length > 1
            ? `打包下载 ZIP (${doneTasks.length})`
            : '下载图片'}
        </button>
      </div>
    </div>
  )
}
