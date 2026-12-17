import { useEffect, useRef, useState } from 'react'
import {
  ArrowLeftRight,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  Loader2,
  X,
  ZoomIn,
} from 'lucide-react'
import { FORMAT_META } from '../engines/types'
import { useTaskStore } from '../store/useTaskStore'
import { copyTaskResultToClipboard } from '../utils/clipboard'
import { downloadSingleTask } from '../utils/download'
import { calcSavingsPercent, formatBytes } from '../utils/format'

type ZoomMode = 'fit' | 1 | 2

export function CompareModal() {
  const compareTaskId = useTaskStore((s) => s.compareTaskId)
  const tasks = useTaskStore((s) => s.tasks)
  const appendSuffix = useTaskStore((s) => s.appendFilenameSuffix)
  const closeCompare = useTaskStore((s) => s.closeCompare)
  const stepCompare = useTaskStore((s) => s.stepCompare)
  const recompressTask = useTaskStore((s) => s.recompressTask)
  const showNotice = useTaskStore((s) => s.showNotice)

  const task = compareTaskId
    ? tasks.find((t) => t.id === compareTaskId) ?? null
    : null
  const comparableTasks = tasks.filter(
    (t) => t.status === 'done' || t.id === compareTaskId
  )
  const currentIndex = comparableTasks.findIndex((t) => t.id === compareTaskId)
  const hasMultiple = comparableTasks.length > 1

  const [split, setSplit] = useState(50)
  const [zoom, setZoom] = useState<ZoomMode>('fit')
  const [localQuality, setLocalQuality] = useState(76)
  const [copied, setCopied] = useState(false)
  const stageRef = useRef<HTMLDivElement>(null)
  const draggingRef = useRef(false)
  const qualityDebounceRef = useRef<number | null>(null)

  useEffect(() => {
    if (task) {
      setLocalQuality(task.appliedOptions.quality)
      setSplit(50)
      setZoom('fit')
      setCopied(false)
    }
    return () => {
      if (qualityDebounceRef.current !== null) {
        window.clearTimeout(qualityDebounceRef.current)
        qualityDebounceRef.current = null
      }
    }
  }, [compareTaskId])

  useEffect(() => {
    if (!task) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        closeCompare()
      } else if (e.key === 'ArrowLeft' && hasMultiple) {
        e.preventDefault()
        stepCompare(-1)
      } else if (e.key === 'ArrowRight' && hasMultiple) {
        e.preventDefault()
        stepCompare(1)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [task, hasMultiple, closeCompare, stepCompare])

  if (!task) return null

  const result = task.result
  const isProcessing = task.status === 'queued' || task.status === 'processing'
  const savings = result
    ? calcSavingsPercent(result.originalSize, result.compressedSize)
    : 0

  const updateSplitFromClientX = (clientX: number) => {
    const rect = stageRef.current?.getBoundingClientRect()
    if (!rect || rect.width <= 0) return
    const percent = ((clientX - rect.left) / rect.width) * 100
    setSplit(Math.max(2, Math.min(98, percent)))
  }

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    draggingRef.current = true
    e.currentTarget.setPointerCapture(e.pointerId)
    updateSplitFromClientX(e.clientX)
  }

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current) return
    updateSplitFromClientX(e.clientX)
  }

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    draggingRef.current = false
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId)
    }
  }

  const handleQualityChange = (nextQuality: number) => {
    setLocalQuality(nextQuality)
    if (qualityDebounceRef.current !== null) {
      window.clearTimeout(qualityDebounceRef.current)
    }
    qualityDebounceRef.current = window.setTimeout(() => {
      qualityDebounceRef.current = null
      recompressTask(task.id, {
        ...task.appliedOptions,
        preset: 'custom',
        quality: nextQuality,
      })
    }, 300)
  }

  const handleCopy = async () => {
    try {
      const kind = await copyTaskResultToClipboard(task)
      setCopied(true)
      showNotice(
        'success',
        kind === 'svg'
          ? '已复制精简后的 SVG 代码'
          : '已复制图片到剪贴板，可直接 Ctrl+V 粘贴'
      )
      window.setTimeout(() => setCopied(false), 1800)
    } catch (err) {
      showNotice(
        'warning',
        err instanceof Error ? err.message : '复制失败，请直接下载图片'
      )
    }
  }

  const displayW = result?.width || 0
  const displayH = result?.height || 0
  const zoomedStyle: React.CSSProperties | undefined =
    zoom !== 'fit' && displayW > 0 && displayH > 0
      ? {
          width: `${Math.round(displayW * zoom)}px`,
          height: `${Math.round(displayH * zoom)}px`,
        }
      : undefined

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-3 backdrop-blur-sm sm:p-6"
      onClick={closeCompare}
      role="dialog"
      aria-modal="true"
      aria-label="画质前后对比"
    >
      <div
        className="flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-3xl border border-slate-200/80 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900"
        onClick={(e) => e.stopPropagation()}
      >
        {/* 弹窗顶栏 */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200/80 px-5 py-3.5 dark:border-slate-800">
          <div className="flex min-w-0 items-center gap-3">
            {hasMultiple && (
              <div className="flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 p-0.5 dark:border-slate-700 dark:bg-slate-800">
                <button
                  type="button"
                  onClick={() => stepCompare(-1)}
                  aria-label="上一张"
                  title="上一张 (←)"
                  className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg text-slate-600 transition hover:bg-white hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-700 dark:hover:text-white"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <span className="px-1.5 font-mono text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                  {currentIndex + 1}/{comparableTasks.length}
                </span>
                <button
                  type="button"
                  onClick={() => stepCompare(1)}
                  aria-label="下一张"
                  title="下一张 (→)"
                  className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg text-slate-600 transition hover:bg-white hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-700 dark:hover:text-white"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>
            )}

            <div className="min-w-0">
              <h3 className="truncate text-sm font-bold text-slate-900 dark:text-white">
                {task.name}
              </h3>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                拖动中线对比细节
                {result && result.width > 0
                  ? ` · ${result.width}×${result.height}`
                  : ''}
                {hasMultiple ? ' · 键盘 ← / → 切换' : ''}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {/* 缩放切换 */}
            <div className="flex items-center rounded-xl bg-slate-100 p-1 text-xs dark:bg-slate-800">
              <ZoomIn className="mx-1.5 h-3.5 w-3.5 text-slate-400" />
              {(['fit', 1, 2] as ZoomMode[]).map((mode) => {
                const label = mode === 'fit' ? '适应' : `${mode * 100}%`
                const active = zoom === mode
                return (
                  <button
                    key={String(mode)}
                    type="button"
                    onClick={() => setZoom(mode)}
                    className={`cursor-pointer rounded-lg px-2.5 py-1 font-semibold transition ${
                      active
                        ? 'bg-white text-slate-900 shadow-2xs dark:bg-slate-700 dark:text-white'
                        : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
                    }`}
                  >
                    {label}
                  </button>
                )
              })}
            </div>

            <button
              type="button"
              onClick={closeCompare}
              aria-label="关闭对比弹窗"
              className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-xl text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
            >
              <X className="h-4.5 w-4.5" />
            </button>
          </div>
        </div>

        {/* 对比画布区 */}
        <div className="checkerboard relative flex-1 overflow-auto p-4 sm:p-6">
          <div className="flex min-h-[300px] items-center justify-center sm:min-h-[420px]">
            <div
              ref={stageRef}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              style={zoomedStyle}
              className={`relative select-none overflow-hidden rounded-xl shadow-lg ring-1 ring-slate-900/10 cursor-ew-resize dark:ring-white/10 ${
                zoom === 'fit' ? 'inline-block max-w-full' : 'shrink-0'
              }`}
            >
              {/* 底层：压缩后图片 */}
              <img
                src={task.compressedUrl || task.originalUrl}
                alt="压缩后效果"
                draggable={false}
                className={
                  zoom === 'fit'
                    ? 'block max-h-[58vh] max-w-full object-contain'
                    : 'block h-full w-full object-contain'
                }
              />

              {/* 顶层裁切：原图 */}
              <img
                src={task.originalUrl}
                alt="原始图片"
                draggable={false}
                style={{ clipPath: `inset(0 ${100 - split}% 0 0)` }}
                className="pointer-events-none absolute inset-0 h-full w-full object-contain"
              />

              {/* 左右标签 */}
              <span className="pointer-events-none absolute left-3 top-3 rounded-lg bg-slate-950/75 px-2.5 py-1 text-[11px] font-semibold text-white backdrop-blur-xs">
                原图 · {FORMAT_META[task.sourceFormat].label} ·{' '}
                {formatBytes(task.originalSize)}
              </span>

              {result && (
                <span className="pointer-events-none absolute right-3 top-3 rounded-lg bg-emerald-600/90 px-2.5 py-1 text-[11px] font-semibold text-white backdrop-blur-xs">
                  瘦身后 · {FORMAT_META[result.outputFormat].label} ·{' '}
                  {formatBytes(result.compressedSize)}
                  {savings > 0 ? ` (-${savings}%)` : ''}
                </span>
              )}

              {/* 拉杆中线 */}
              <div
                style={{ left: `${split}%` }}
                className="pointer-events-none absolute inset-y-0 -ml-px w-0.5 bg-white shadow-[0_0_8px_rgba(0,0,0,0.6)]"
              >
                <div className="absolute left-1/2 top-1/2 flex h-9 w-9 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-2 border-white bg-emerald-600 text-white shadow-lg">
                  <ArrowLeftRight className="h-4 w-4" />
                </div>
              </div>

              {/* 重压中遮罩 */}
              {isProcessing && (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-slate-950/45 text-white backdrop-blur-[2px]">
                  <Loader2 className="h-7 w-7 animate-spin text-emerald-400" />
                  <span className="text-xs font-semibold">
                    {task.stage || '正在重新压缩...'} ({task.progress}%)
                  </span>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* 底部单图画质微调（松手自动预览）与快捷导出栏 */}
        <div className="flex flex-col justify-between gap-3 border-t border-slate-200/80 bg-slate-50/80 px-5 py-3.5 sm:flex-row sm:items-center dark:border-slate-800 dark:bg-slate-900/80">
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
              单图画质
            </span>
            <div className="relative flex w-40 items-center">
              <div className="pointer-events-none absolute inset-x-0 h-1.5 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700">
                <div
                  className="h-full bg-emerald-500 transition-all"
                  style={{ width: `${((localQuality - 10) / 90) * 100}%` }}
                />
              </div>
              <input
                type="range"
                min={10}
                max={100}
                step={1}
                value={localQuality}
                onChange={(e) =>
                  handleQualityChange(parseInt(e.target.value, 10))
                }
                className="minit-range relative z-10 w-full"
              />
            </div>
            <span className="rounded-md bg-emerald-50 px-2 py-0.5 font-mono text-xs font-bold text-emerald-700 dark:bg-emerald-950/80 dark:text-emerald-300">
              {localQuality}%
            </span>
            <span className="text-[11px] text-slate-400">拖动即刷新预览</span>
          </div>

          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              disabled={!result || isProcessing}
              onClick={handleCopy}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              {copied ? (
                <Check className="h-3.5 w-3.5 text-emerald-500" />
              ) : (
                <Copy className="h-3.5 w-3.5" />
              )}
              {copied ? '已复制' : '复制图片'}
            </button>

            <button
              type="button"
              disabled={!result || isProcessing}
              onClick={() => downloadSingleTask(task, appendSuffix)}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white shadow-xs transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-emerald-500 dark:text-slate-950 dark:hover:bg-emerald-400"
            >
              <Download className="h-3.5 w-3.5" />
              下载此图
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
