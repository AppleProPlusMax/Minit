import { useRef, useState } from 'react'
import {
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

  const doneTasks = tasks.filter((t) => t.status === 'done' && t.result)
  const activeCount = tasks.filter(
    (t) => t.status === 'queued' || t.status === 'processing'
  ).length

  const totalOriginal = doneTasks.reduce((sum, t) => sum + t.originalSize, 0)
  const totalCompressed = doneTasks.reduce(
    (sum, t) => sum + (t.result?.compressedSize ?? t.originalSize),
    0
  )
  const savedBytes = Math.max(0, totalOriginal - totalCompressed)
  const savedPercent = calcSavingsPercent(totalOriginal, totalCompressed)

  const handleBatchDownload = async () => {
    if (doneTasks.length === 0 || zipping) return
    if (doneTasks.length === 1) {
      downloadSingleTask(doneTasks[0], appendSuffix)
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

      {/* 左侧统计汇总 */}
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
        <div>
          <div className="flex items-center gap-2 text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>
              已完成 <strong className="text-slate-900 dark:text-white">{doneTasks.length}</strong> / {tasks.length} 张
            </span>
            {activeCount > 0 && (
              <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-700 dark:bg-amber-950/60 dark:text-amber-300">
                <Loader2 className="h-3 w-3 animate-spin" />
                处理中 {activeCount}
              </span>
            )}
          </div>

          <div className="mt-1 flex flex-wrap items-center gap-2">
            {doneTasks.length > 0 ? (
              <>
                <span className="text-sm font-medium text-slate-500 line-through decoration-slate-300 dark:text-slate-400 dark:decoration-slate-600">
                  {formatBytes(totalOriginal)}
                </span>
                <ArrowRight className="h-3.5 w-3.5 text-slate-400" />
                <span className="text-base font-bold text-slate-900 dark:text-white">
                  {formatBytes(totalCompressed)}
                </span>
                {savedBytes > 0 ? (
                  <span className="inline-flex items-center rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-bold text-emerald-700 dark:bg-emerald-950/80 dark:text-emerald-300">
                    共省 {formatBytes(savedBytes)} (-{savedPercent}%)
                  </span>
                ) : (
                  <span className="inline-flex items-center rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                    体积已是最优
                  </span>
                )}
              </>
            ) : (
              <span className="text-sm text-slate-500 dark:text-slate-400">
                正在队列中本地计算瘦身体积...
              </span>
            )}
          </div>
        </div>
      </div>

      {/* 右侧操作按钮 */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition hover:border-slate-300 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-200 dark:hover:bg-slate-800"
        >
          <Plus className="h-3.5 w-3.5" />
          添加图片
        </button>

        <button
          type="button"
          onClick={recompressAll}
          className={`inline-flex cursor-pointer items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold transition ${
            optionsDirty
              ? 'border border-amber-300 bg-amber-50 text-amber-800 shadow-xs hover:bg-amber-100 dark:border-amber-700/70 dark:bg-amber-950/60 dark:text-amber-300 dark:hover:bg-amber-950'
              : 'border border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-200 dark:hover:bg-slate-800'
          }`}
        >
          <RefreshCw className={`h-3.5 w-3.5 ${optionsDirty ? 'text-amber-600 dark:text-amber-400' : ''}`} />
          {optionsDirty ? '应用参数重压' : '全部重压'}
        </button>

        <button
          type="button"
          onClick={clearTasks}
          title="清空所有任务"
          className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-500 transition hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-400 dark:hover:border-rose-900/70 dark:hover:bg-rose-950/50 dark:hover:text-rose-400"
        >
          <Trash2 className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">清空</span>
        </button>

        <button
          type="button"
          disabled={doneTasks.length === 0 || zipping}
          onClick={handleBatchDownload}
          className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white shadow-sm shadow-emerald-600/20 transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-emerald-500 dark:text-slate-950 dark:hover:bg-emerald-400"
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
