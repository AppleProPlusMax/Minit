import { memo, useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertCircle,
  ArrowRight,
  Check,
  CheckCircle2,
  Copy,
  Download,
  Eye,
  ImageOff,
  Loader2,
  RotateCcw,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react'
import { FORMAT_META, type ImageTask } from '../engines/types'
import { useTaskStore } from '../store/useTaskStore'
import { copyTaskResultToClipboard } from '../utils/clipboard'
import { downloadSingleTask } from '../utils/download'
import {
  calcSavingsPercent,
  formatBytes,
  formatDuration,
} from '../utils/format'
import { throttle } from '../utils/timing'

const TaskRow = memo(function TaskRow({ task }: { task: ImageTask }) {
  const appendSuffix = useTaskStore((s) => s.appendFilenameSuffix)
  const openCompare = useTaskStore((s) => s.openCompare)
  const cancelTask = useTaskStore((s) => s.cancelTask)
  const removeTask = useTaskStore((s) => s.removeTask)
  const recompressTask = useTaskStore((s) => s.recompressTask)
  const showNotice = useTaskStore((s) => s.showNotice)

  const [copied, setCopied] = useState(false)
  const [downloaded, setDownloaded] = useState(false)
  const [thumbBroken, setThumbBroken] = useState(false)
  const copyingRef = useRef(false)
  const copyTimerRef = useRef<number | null>(null)
  const downloadTimerRef = useRef<number | null>(null)

  const thumbSrc = task.thumbnailUrl || task.compressedUrl || task.originalUrl

  // 高频按钮首触发节流（点下立即响应，防手抖连点触发多次下载/复制/重试）
  const throttledDownload = useMemo(
    () =>
      throttle(
        (targetTask: ImageTask, suffix: boolean) => {
          downloadSingleTask(targetTask, suffix)
          setDownloaded(true)
          if (downloadTimerRef.current !== null) {
            window.clearTimeout(downloadTimerRef.current)
          }
          downloadTimerRef.current = window.setTimeout(() => {
            downloadTimerRef.current = null
            setDownloaded(false)
          }, 1500)
        },
        600,
        { leading: true, trailing: false }
      ),
    []
  )

  const throttledRetry = useMemo(
    () =>
      throttle((taskId: string) => recompressTask(taskId), 400, {
        leading: true,
        trailing: false,
      }),
    [recompressTask]
  )

  useEffect(() => {
    setThumbBroken(false)
  }, [thumbSrc])

  useEffect(() => {
    return () => {
      throttledDownload.cancel()
      throttledRetry.cancel()
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current)
      if (downloadTimerRef.current !== null) window.clearTimeout(downloadTimerRef.current)
    }
  }, [throttledDownload, throttledRetry])

  const result = task.result
  const deltaBytes = result ? result.originalSize - result.compressedSize : 0
  const savings = result
    ? calcSavingsPercent(result.originalSize, result.compressedSize)
    : 0
  const remainingPercent = result
    ? Math.max(4, Math.min(100, Math.round((result.compressedSize / Math.max(1, result.originalSize)) * 100)))
    : 100

  const sourceLabel = FORMAT_META[task.sourceFormat].label
  const targetLabel = result
    ? FORMAT_META[result.outputFormat].label
    : sourceLabel
  const formatChanged = Boolean(result && result.outputFormat !== task.sourceFormat)
  const isActive = task.status === 'queued' || task.status === 'processing'

  const handleCopy = async () => {
    if (copyingRef.current) return
    copyingRef.current = true
    try {
      const kind = await copyTaskResultToClipboard(task)
      setCopied(true)
      showNotice(
        'success',
        kind === 'svg'
          ? '已复制精简后的 SVG 代码'
          : '已复制图片到剪贴板，可直接 Ctrl+V 粘贴'
      )
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current)
      copyTimerRef.current = window.setTimeout(() => {
        copyTimerRef.current = null
        setCopied(false)
      }, 1800)
    } catch (err) {
      showNotice(
        'warning',
        err instanceof Error ? err.message : '复制失败，请直接下载图片'
      )
    } finally {
      copyingRef.current = false
    }
  }

  const handleDownload = () => {
    throttledDownload(task, appendSuffix)
  }

  return (
    <div className="group flex flex-col gap-3 rounded-2xl border border-slate-200/80 bg-white p-3.5 transition hover:border-slate-300/90 hover:shadow-xs sm:flex-row sm:items-center sm:gap-4 dark:border-slate-800/80 dark:bg-slate-900/90 dark:hover:border-slate-700">
      {/* 缩略图 + 主信息 */}
      <div className="flex min-w-0 flex-1 items-center gap-3.5">
        <button
          type="button"
          disabled={task.status !== 'done'}
          onClick={() => openCompare(task.id)}
          title={task.status === 'done' ? '点击对比前后画质' : task.name}
          className="checkerboard relative h-14 w-14 shrink-0 overflow-hidden rounded-xl border border-slate-200/80 cursor-pointer disabled:cursor-default dark:border-slate-700/80"
        >
          {thumbBroken ? (
            <span className="flex h-full w-full items-center justify-center bg-slate-100 text-slate-400 dark:bg-slate-800 dark:text-slate-500">
              <ImageOff className="h-5 w-5" />
            </span>
          ) : (
            <img
              src={thumbSrc}
              alt={task.name}
              loading="lazy"
              decoding="async"
              onError={() => setThumbBroken(true)}
              className="h-full w-full object-cover"
            />
          )}
          {task.status === 'done' && (
            <span className="absolute inset-0 flex items-center justify-center bg-slate-900/45 text-white opacity-0 transition group-hover:opacity-100">
              <Eye className="h-4 w-4" />
            </span>
          )}
        </button>

        <div className="min-w-0 flex-1">
          {/* 第一行：文件名 + 格式转化 + 分辨率 */}
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <h3
              title={task.name}
              className="max-w-[200px] truncate text-sm font-semibold text-slate-900 sm:max-w-[270px] dark:text-white"
            >
              {task.name}
            </h3>

            <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold tracking-wide text-slate-600 dark:bg-slate-800 dark:text-slate-300">
              {sourceLabel}
              {formatChanged && (
                <>
                  <ArrowRight className="h-2.5 w-2.5 text-emerald-500" />
                  <span className="text-emerald-700 dark:text-emerald-400">
                    {targetLabel}
                  </span>
                </>
              )}
            </span>

            {result && result.width > 0 && result.height > 0 && (
              <span className="hidden text-[11px] text-slate-400 sm:inline">
                {result.originalWidth !== result.width ||
                result.originalHeight !== result.height
                  ? `${result.originalWidth}×${result.originalHeight} → ${result.width}×${result.height}`
                  : `${result.width}×${result.height}`}
              </span>
            )}
          </div>

          {/* 第二行：进度 / 瘦身结果与直观比例条 / 错误 */}
          {isActive && (
            <div className="mt-2">
              <div className="mb-1 flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                <span className="inline-flex items-center gap-1.5">
                  <Loader2 className="h-3 w-3 animate-spin text-emerald-500" />
                  {task.stage || '准备压缩...'}
                </span>
                <span className="font-mono">{task.progress}%</span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-emerald-500 to-teal-400 transition-all duration-200"
                  style={{ width: `${Math.max(6, task.progress)}%` }}
                />
              </div>
            </div>
          )}

          {task.status === 'done' && result && (
            <div className="mt-1.5 space-y-1.5">
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs">
                <div className="flex items-center gap-1.5">
                  <span className="text-slate-400 line-through">
                    {formatBytes(result.originalSize)}
                  </span>
                  <ArrowRight className="h-3 w-3 text-slate-400" />
                  <span className="font-bold text-slate-800 dark:text-slate-100">
                    {formatBytes(result.compressedSize)}
                  </span>
                </div>

                {result.keptOriginal ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-sky-50 px-2 py-0.5 text-[11px] font-medium text-sky-700 dark:bg-sky-950/60 dark:text-sky-300">
                    <CheckCircle2 className="h-3 w-3" />
                    已是最优
                  </span>
                ) : deltaBytes > 0 ? (
                  <span className="inline-flex items-center rounded-full bg-emerald-100/90 px-2 py-0.5 text-[11px] font-bold text-emerald-700 dark:bg-emerald-950/80 dark:text-emerald-300">
                    {savings > 0 ? `-${savings}%` : '-<1%'}
                  </span>
                ) : deltaBytes < 0 ? (
                  <span className="inline-flex items-center rounded-full bg-amber-100/80 px-2 py-0.5 text-[11px] font-semibold text-amber-700 dark:bg-amber-950/70 dark:text-amber-300">
                    {Math.abs(savings) > 0 ? `+${Math.abs(savings)}%` : '+<1%'}
                  </span>
                ) : (
                  <span className="inline-flex items-center rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                    0%
                  </span>
                )}

                {result.sanitized && (
                  <span
                    title="已自动剥离 SVG 中的脚本或外部追踪链接"
                    className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300"
                  >
                    <ShieldCheck className="h-3 w-3" />
                    已清理风险脚本
                  </span>
                )}

                <span className="hidden text-[11px] text-slate-400 md:inline">
                  {formatDuration(result.durationMs)}
                </span>
              </div>

              {/* 体积瘦身直观对比条 */}
              {!result.keptOriginal && deltaBytes > 0 && (
                <div
                  title={`压缩后体积约为原图的 ${remainingPercent}%`}
                  className="h-1 w-full max-w-[220px] overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800"
                >
                  <div
                    className="h-full rounded-full bg-emerald-500/85 transition-all duration-300 dark:bg-emerald-400/85"
                    style={{ width: `${remainingPercent}%` }}
                  />
                </div>
              )}
            </div>
          )}

          {(task.status === 'error' || task.status === 'cancelled') && (
            <div className="mt-1.5 flex items-center gap-1.5 text-xs text-rose-600 dark:text-rose-400">
              <AlertCircle className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">{task.error || '任务未完成'}</span>
            </div>
          )}
        </div>
      </div>

      {/* 右侧快捷操作区 */}
      <div className="flex shrink-0 items-center justify-end gap-1.5 border-t border-slate-100 pt-2.5 sm:border-t-0 sm:pt-0 dark:border-slate-800">
        {isActive && (
          <button
            type="button"
            onClick={() => cancelTask(task.id)}
            className="inline-flex cursor-pointer items-center gap-1 rounded-xl border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-600 transition hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600 dark:border-slate-700 dark:text-slate-300 dark:hover:border-rose-900 dark:hover:bg-rose-950/50 dark:hover:text-rose-400"
          >
            <X className="h-3.5 w-3.5" />
            取消
          </button>
        )}

        {task.status === 'done' && (
          <>
            <button
              type="button"
              onClick={() => openCompare(task.id)}
              title="分屏对比前后画质"
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition hover:border-emerald-300 hover:bg-emerald-50/70 hover:text-emerald-700 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-200 dark:hover:border-emerald-600/60 dark:hover:bg-emerald-950/50 dark:hover:text-emerald-300"
            >
              <Eye className="h-3.5 w-3.5" />
              <span>对比</span>
            </button>

            <button
              type="button"
              onClick={handleCopy}
              title="复制到剪贴板，可直接粘贴到聊天或文档"
              className={`inline-flex cursor-pointer items-center gap-1 rounded-xl border px-2.5 py-1.5 text-xs font-medium transition ${
                copied
                  ? 'border-emerald-300 bg-emerald-50 text-emerald-700 dark:border-emerald-700 dark:bg-emerald-950/70 dark:text-emerald-300'
                  : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-200 dark:hover:bg-slate-800'
              }`}
            >
              {copied ? (
                <Check className="h-3.5 w-3.5" />
              ) : (
                <Copy className="h-3.5 w-3.5" />
              )}
              <span className="hidden sm:inline">{copied ? '已复制' : '复制'}</span>
            </button>

            <button
              type="button"
              onClick={handleDownload}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-emerald-600/10 px-2.5 py-1.5 text-xs font-semibold text-emerald-700 transition hover:bg-emerald-600 hover:text-white dark:bg-emerald-500/15 dark:text-emerald-300 dark:hover:bg-emerald-500 dark:hover:text-slate-950"
            >
              {downloaded ? (
                <Check className="h-3.5 w-3.5" />
              ) : (
                <Download className="h-3.5 w-3.5" />
              )}
              <span>{downloaded ? '已保存' : '下载'}</span>
            </button>
          </>
        )}

        {(task.status === 'error' || task.status === 'cancelled') && (
          <button
            type="button"
            onClick={() => throttledRetry(task.id)}
            className="inline-flex cursor-pointer items-center gap-1 rounded-xl border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            重试
          </button>
        )}

        <button
          type="button"
          onClick={() => removeTask(task.id)}
          aria-label="移除该图片"
          title="移除"
          className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-xl text-slate-400 transition hover:bg-slate-100 hover:text-rose-500 dark:hover:bg-slate-800 dark:hover:text-rose-400"
        >
          <Trash2 className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  )
})

export function FileTaskList() {
  const tasks = useTaskStore((s) => s.tasks)

  return (
    <div className="space-y-2.5">
      {tasks.map((task) => (
        <TaskRow key={task.id} task={task} />
      ))}
    </div>
  )
}
