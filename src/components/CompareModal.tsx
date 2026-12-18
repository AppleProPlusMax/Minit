import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  AlertCircle,
  ArrowLeftRight,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  Loader2,
  RotateCcw,
  X,
  ZoomIn,
} from 'lucide-react'
import { FORMAT_META } from '../engines/types'
import { useTaskStore } from '../store/useTaskStore'
import { copyTaskResultToClipboard } from '../utils/clipboard'
import { downloadSingleTask } from '../utils/download'
import { calcSavingsPercent, formatBytes } from '../utils/format'
import { debounce, rafThrottle, throttle } from '../utils/timing'

type ZoomMode = 'fit' | 1 | 2

export function CompareModal() {
  // 弹窗未打开时仅订阅 compareTaskId，避免批量压缩进度变化触发无效重渲染
  const compareTaskId = useTaskStore((s) => s.compareTaskId)
  if (!compareTaskId) return null
  return <CompareModalContent compareTaskId={compareTaskId} />
}

function CompareModalContent({ compareTaskId }: { compareTaskId: string }) {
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

  const [zoom, setZoom] = useState<ZoomMode>('fit')
  const [localQuality, setLocalQuality] = useState(76)
  const [copied, setCopied] = useState(false)
  const [naturalSize, setNaturalSize] = useState<{ w: number; h: number }>({
    w: 0,
    h: 0,
  })

  // 纯 Ref 驱动的高帧率拖拽状态（拖拽过程中零 React 重渲染）
  const stageRef = useRef<HTMLDivElement>(null)
  const clipWrapperRef = useRef<HTMLDivElement>(null)
  const originalImgRef = useRef<HTMLImageElement>(null)
  const dividerTrackRef = useRef<HTMLDivElement>(null)
  const dividerHandleRef = useRef<HTMLDivElement>(null)

  const splitRatioRef = useRef(0.5)
  const stageWidthRef = useRef(0)
  const dragRectRef = useRef<{ left: number; width: number } | null>(null)
  const draggingRef = useRef(false)
  const copyingRef = useRef(false)
  const copyTimerRef = useRef<number | null>(null)
  const cleanupWindowListenersRef = useRef<(() => void) | null>(null)

  /**
   * 纯 GPU 合成层更新分屏位置（零 Layout、零 Paint、零 React setState）
   * 通过外层容器左移 -(W - x)px + 内层原图反向右移 +(W - x)px，
   * 保证原图像素 0 误差静止对齐，同时全走 GPU translate3d 合成器。
   */
  const applySplitToDom = useCallback((ratio: number, widthOverride?: number) => {
    const clamped = Math.max(0.01, Math.min(0.99, ratio))
    splitRatioRef.current = clamped

    const clipEl = clipWrapperRef.current
    const origEl = originalImgRef.current
    const dividerEl = dividerTrackRef.current
    if (!clipEl || !origEl || !dividerEl) return

    const width = widthOverride ?? stageWidthRef.current
    if (width > 0) {
      const x = Math.round(width * clamped)
      const shift = Math.round(width) - x
      clipEl.style.transform = `translate3d(${-shift}px, 0, 0)`
      origEl.style.transform = `translate3d(${shift}px, 0, 0)`
      dividerEl.style.transform = `translate3d(${x}px, 0, 0)`
    } else {
      const pct = clamped * 100
      const invPct = 100 - pct
      clipEl.style.transform = `translate3d(${-invPct}%, 0, 0)`
      origEl.style.transform = `translate3d(${invPct}%, 0, 0)`
      dividerEl.style.transform = `translate3d(${pct}%, 0, 0)`
    }
  }, [])

  const syncStageDimensions = useCallback(() => {
    const el = stageRef.current
    if (!el) return
    const width = el.clientWidth
    stageWidthRef.current = width
    applySplitToDom(splitRatioRef.current, width)
  }, [applySplitToDom])

  // 帧节流拖拽更新（每帧至多一次 GPU transform 写入）
  const rafApplyDrag = useMemo(
    () =>
      rafThrottle((clientX: number) => {
        const rect = dragRectRef.current
        if (!rect || rect.width <= 0) return
        applySplitToDom((clientX - rect.left) / rect.width, rect.width)
      }),
    [applySplitToDom]
  )

  // 帧节流容器尺寸同步（窗口拖拽缩放时不产生布局抖动）
  const rafSyncStage = useMemo(
    () => rafThrottle(() => syncStageDimensions()),
    [syncStageDimensions]
  )

  // 单图画质防抖（320ms，拖动滑块停手后触发重压）
  const debouncedSingleRecompress = useMemo(
    () =>
      debounce((targetTaskId: string, nextQuality: number) => {
        const latestTask = useTaskStore
          .getState()
          .tasks.find((t) => t.id === targetTaskId)
        if (!latestTask) return
        recompressTask(targetTaskId, {
          ...latestTask.appliedOptions,
          preset: 'custom',
          quality: nextQuality,
        })
      }, 320),
    [recompressTask]
  )

  // 左右翻页节流（140ms 首触发：单按零延迟、长按方向键匀速翻页不闪屏）
  const throttledStepCompare = useMemo(
    () =>
      throttle((delta: -1 | 1) => stepCompare(delta), 140, {
        leading: true,
        trailing: false,
      }),
    [stepCompare]
  )

  // 单张下载节流（600ms 首触发，防止误连点弹出多个重复下载）
  const throttledDownload = useMemo(
    () =>
      throttle(
        (targetId: string, suffix: boolean) => {
          const latestTask = useTaskStore
            .getState()
            .tasks.find((t) => t.id === targetId)
          if (latestTask) downloadSingleTask(latestTask, suffix)
        },
        600,
        { leading: true, trailing: false }
      ),
    []
  )

  const stopDragging = useCallback(() => {
    draggingRef.current = false
    rafApplyDrag.flush()
    dragRectRef.current = null

    if (dividerHandleRef.current) {
      dividerHandleRef.current.dataset.dragging = 'false'
    }
    document.body.style.cursor = ''
    document.body.style.userSelect = ''

    if (cleanupWindowListenersRef.current) {
      cleanupWindowListenersRef.current()
      cleanupWindowListenersRef.current = null
    }
  }, [rafApplyDrag])

  // 切换图片或卸载时重置状态并清理所有防抖/节流控制器
  useLayoutEffect(() => {
    if (!task) return
    splitRatioRef.current = 0.5
    setLocalQuality(task.appliedOptions.quality)
    setZoom('fit')
    setCopied(false)
    setNaturalSize({ w: 0, h: 0 })

    return () => {
      stopDragging()
      rafApplyDrag.cancel()
      rafSyncStage.cancel()
      debouncedSingleRecompress.cancel()
      throttledStepCompare.cancel()
      throttledDownload.cancel()
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current)
        copyTimerRef.current = null
      }
    }
  }, [
    compareTaskId,
    stopDragging,
    rafApplyDrag,
    rafSyncStage,
    debouncedSingleRecompress,
    throttledStepCompare,
    throttledDownload,
  ])

  // 监听对比容器尺寸变化（窗口缩放、切换 100%/200%、图片加载完成）
  useLayoutEffect(() => {
    if (!task) return
    const el = stageRef.current
    if (!el) return

    syncStageDimensions()

    const observer = new ResizeObserver(() => {
      rafSyncStage()
    })
    observer.observe(el)
    return () => {
      observer.disconnect()
      rafSyncStage.cancel()
    }
  }, [task?.id, zoom, syncStageDimensions, rafSyncStage])

  // 键盘快捷键：Esc 关闭，← / → 节流切换上一张/下一张
  useEffect(() => {
    if (!task) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        closeCompare()
      } else if (e.key === 'ArrowLeft' && hasMultiple) {
        e.preventDefault()
        throttledStepCompare(-1)
      } else if (e.key === 'ArrowRight' && hasMultiple) {
        e.preventDefault()
        throttledStepCompare(1)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [task, hasMultiple, closeCompare, throttledStepCompare])

  if (!task) return null

  const result = task.result
  const isProcessing = task.status === 'queued' || task.status === 'processing'
  const savings = result
    ? calcSavingsPercent(result.originalSize, result.compressedSize)
    : 0

  const startDragging = (clientX: number) => {
    const el = stageRef.current
    if (!el) return

    // 仅在按下瞬间读取一次 rect，拖动全程零 Layout Thrashing
    const rect = el.getBoundingClientRect()
    if (rect.width <= 0) return

    stopDragging()
    draggingRef.current = true
    stageWidthRef.current = rect.width
    dragRectRef.current = { left: rect.left, width: rect.width }

    if (dividerHandleRef.current) {
      dividerHandleRef.current.dataset.dragging = 'true'
    }
    document.body.style.cursor = 'ew-resize'
    document.body.style.userSelect = 'none'

    // 立即跳转到点击处
    applySplitToDom((clientX - rect.left) / rect.width, rect.width)

    const onMove = (ev: PointerEvent) => {
      if (!draggingRef.current) return
      ev.preventDefault()
      rafApplyDrag(ev.clientX)
    }

    const onUp = () => {
      stopDragging()
    }

    window.addEventListener('pointermove', onMove, { passive: false })
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onUp)
    window.addEventListener('blur', onUp)

    cleanupWindowListenersRef.current = () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onUp)
      window.removeEventListener('blur', onUp)
    }
  }

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return
    // 阻断浏览器原生图片拖拽/文本选区，防止整图被拖走导致摇杆不动
    e.preventDefault()
    e.stopPropagation()
    startDragging(e.clientX)
  }

  const handleQualityChange = (nextQuality: number) => {
    setLocalQuality(nextQuality)
    debouncedSingleRecompress(task.id, nextQuality)
  }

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

  const displayW = result?.width || naturalSize.w
  const displayH = result?.height || naturalSize.h
  const deltaBytes = result ? result.originalSize - result.compressedSize : 0
  const zoomedStyle: React.CSSProperties | undefined =
    zoom !== 'fit' && displayW > 0 && displayH > 0
      ? {
          width: `${Math.round(displayW * zoom)}px`,
          height: `${Math.round(displayH * zoom)}px`,
        }
      : undefined

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-3 sm:p-6"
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
                  onClick={() => throttledStepCompare(-1)}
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
                  onClick={() => throttledStepCompare(1)}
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
                在图片上左右拖动对比细节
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

        {/* 对比画布区：使用 flex + 子元素 m-auto，小图完美居中、100%/200% 大图不发生左/顶部负坐标截断 */}
        <div
          className="checkerboard no-native-drag relative flex-1 overflow-auto p-4 sm:p-6"
          onDragStart={(e) => e.preventDefault()}
        >
          <div className="flex min-h-[300px] min-w-full sm:min-h-[420px]">
            <div
              ref={stageRef}
              onPointerDown={handlePointerDown}
              onMouseDown={(e) => e.preventDefault()}
              onDragStart={(e) => e.preventDefault()}
              style={zoomedStyle}
              className={`no-native-drag relative m-auto touch-none overflow-hidden rounded-xl shadow-lg ring-1 ring-slate-900/10 cursor-ew-resize dark:ring-white/10 ${
                zoom === 'fit' ? 'inline-block max-w-full' : 'shrink-0'
              }`}
            >
              {/* 底层：压缩后图片（彻底禁用指针和原生拖拽，避免整图被拖走） */}
              <img
                src={task.compressedUrl || task.originalUrl}
                alt="压缩后效果"
                draggable={false}
                decoding="async"
                onLoad={(e) => {
                  const img = e.currentTarget
                  if (img.naturalWidth > 0 && img.naturalHeight > 0) {
                    setNaturalSize({ w: img.naturalWidth, h: img.naturalHeight })
                  }
                  syncStageDimensions()
                }}
                onDragStart={(e) => e.preventDefault()}
                className={`no-native-drag pointer-events-none block object-contain ${
                  zoom === 'fit' ? 'max-h-[58vh] max-w-full' : 'h-full w-full'
                }`}
              />

              {/* 顶层纯 GPU 反向平移裁切：原图 */}
              <div
                ref={clipWrapperRef}
                style={{ willChange: 'transform' }}
                className="no-native-drag pointer-events-none absolute inset-0 overflow-hidden"
              >
                <img
                  ref={originalImgRef}
                  src={task.originalUrl}
                  alt="原始图片"
                  draggable={false}
                  decoding="async"
                  onDragStart={(e) => e.preventDefault()}
                  style={{ willChange: 'transform' }}
                  className="no-native-drag pointer-events-none block h-full w-full object-contain"
                />
              </div>

              {/* 左右标签 */}
              <span className="pointer-events-none absolute left-3 top-3 rounded-lg bg-slate-950/80 px-2.5 py-1 text-[11px] font-semibold text-white">
                原图 · {FORMAT_META[task.sourceFormat].label} ·{' '}
                {formatBytes(task.originalSize)}
              </span>

              {result && (
                <span className="pointer-events-none absolute right-3 top-3 rounded-lg bg-emerald-600/95 px-2.5 py-1 text-[11px] font-semibold text-white">
                  瘦身后 · {FORMAT_META[result.outputFormat].label} ·{' '}
                  {formatBytes(result.compressedSize)}
                  {deltaBytes > 0
                    ? ` (${savings > 0 ? `-${savings}%` : '-<1%'})`
                    : deltaBytes < 0
                      ? ` (+${Math.abs(savings) > 0 ? `${Math.abs(savings)}%` : '<1%'})`
                      : ''}
                </span>
              )}

              {/* 拉杆中线（独立 GPU 合成层） */}
              <div
                ref={dividerTrackRef}
                style={{ willChange: 'transform' }}
                className="pointer-events-none absolute inset-0"
              >
                <div className="absolute inset-y-0 -left-px w-0.5 bg-white shadow-[0_0_6px_rgba(0,0,0,0.55)]">
                  <div
                    ref={dividerHandleRef}
                    data-dragging="false"
                    className="absolute left-1/2 top-1/2 flex h-9 w-9 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-2 border-white bg-emerald-600 text-white shadow-lg transition-transform duration-100 data-[dragging=true]:scale-110 data-[dragging=true]:ring-4 data-[dragging=true]:ring-emerald-400/40"
                  >
                    <ArrowLeftRight className="h-4 w-4" />
                  </div>
                </div>
              </div>

              {/* 重压中遮罩 */}
              {isProcessing && (
                <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-2 bg-slate-950/50 text-white">
                  <Loader2 className="h-7 w-7 animate-spin text-emerald-400" />
                  <span className="text-xs font-semibold">
                    {task.stage || '正在重新压缩...'} ({task.progress}%)
                  </span>
                </div>
              )}

              {/* 单图重压失败遮罩 */}
              {task.status === 'error' && (
                <div
                  onPointerDown={(e) => e.stopPropagation()}
                  className="absolute inset-0 flex flex-col items-center justify-center gap-2.5 bg-slate-950/70 px-4 text-center text-white"
                >
                  <AlertCircle className="h-7 w-7 text-rose-400" />
                  <span className="text-xs font-medium text-rose-100">
                    {task.error || '重新压缩失败'}
                  </span>
                  <button
                    type="button"
                    onClick={() => recompressTask(task.id, task.appliedOptions)}
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-white/15 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-white/25"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    重试
                  </button>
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
              onClick={() => throttledDownload(task.id, appendSuffix)}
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
