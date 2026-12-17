import { useRef, useState } from 'react'
import {
  Archive,
  Cpu,
  ImagePlus,
  Layers,
  SplitSquareHorizontal,
  Upload,
} from 'lucide-react'
import { extractFilesFromDataTransfer } from '../utils/files'

interface DropzoneProps {
  variant: 'hero' | 'compact'
  onFilesAdded: (files: File[]) => void
}

const SUPPORTED_FORMATS = ['JPG', 'PNG', 'WebP', 'AVIF', 'SVG']

export function Dropzone({ variant, onFilesAdded }: DropzoneProps) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [isDragging, setIsDragging] = useState(false)
  const dragDepthRef = useRef(0)

  const handleDragEnter = (e: React.DragEvent) => {
    e.preventDefault()
    e.stopPropagation()
    dragDepthRef.current += 1
    setIsDragging(true)
  }

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault()
    e.stopPropagation()
    e.dataTransfer.dropEffect = 'copy'
  }

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault()
    e.stopPropagation()
    dragDepthRef.current -= 1
    if (dragDepthRef.current <= 0) {
      dragDepthRef.current = 0
      setIsDragging(false)
    }
  }

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault()
    e.stopPropagation()
    dragDepthRef.current = 0
    setIsDragging(false)

    const files = await extractFilesFromDataTransfer(e.dataTransfer)
    if (files.length > 0) {
      onFilesAdded(files)
    }
  }

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || [])
    if (files.length > 0) {
      onFilesAdded(files)
    }
    e.target.value = ''
  }

  const triggerSelect = () => inputRef.current?.click()

  if (variant === 'compact') {
    return (
      <div
        onClick={triggerSelect}
        onDragEnter={handleDragEnter}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault()
            triggerSelect()
          }
        }}
        className={`group flex cursor-pointer items-center justify-center gap-3 rounded-2xl border-2 border-dashed px-4 py-4 text-sm transition-all ${
          isDragging
            ? 'border-emerald-500 bg-emerald-50/80 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'
            : 'border-slate-200 bg-white/70 text-slate-500 hover:border-emerald-400/80 hover:bg-emerald-50/30 hover:text-slate-700 dark:border-slate-800 dark:bg-slate-900/50 dark:text-slate-400 dark:hover:border-emerald-500/60 dark:hover:bg-emerald-950/20 dark:hover:text-slate-200'
        }`}
      >
        <input
          ref={inputRef}
          type="file"
          multiple
          accept="image/jpeg,image/png,image/webp,image/avif,image/svg+xml,.jpg,.jpeg,.png,.webp,.avif,.svg"
          onChange={handleInputChange}
          className="hidden"
        />
        <ImagePlus className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
        <span>
          继续拖入图片/文件夹，点击选择，或直接按{' '}
          <kbd className="rounded border border-slate-300 bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
            Ctrl+V
          </kbd>{' '}
          粘贴截图
        </span>
      </div>
    )
  }

  return (
    <section className="mx-auto flex w-full max-w-4xl flex-col items-center py-8 sm:py-14">
      {/* Hero 文案 */}
      <div className="mb-8 text-center sm:mb-10">
        <div className="mb-4 inline-flex items-center gap-1.5 rounded-full border border-slate-200/80 bg-white px-3 py-1 text-xs font-medium text-slate-600 shadow-2xs dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300">
          <Layers className="h-3.5 w-3.5 text-emerald-500" />
          <span>WebAssembly 本地算力 · 无需上传 · 零等待</span>
        </div>
        <h1 className="text-3xl font-extrabold tracking-tight text-slate-900 sm:text-5xl dark:text-white">
          让图片轻装上阵，
          <span className="bg-gradient-to-r from-emerald-600 to-teal-500 bg-clip-text text-transparent dark:from-emerald-400 dark:to-teal-300">
            不离开浏览器
          </span>
        </h1>
        <p className="mx-auto mt-3.5 max-w-xl text-sm leading-relaxed text-slate-500 sm:text-base dark:text-slate-400">
          支持批量压缩与格式转换，内置 MozJPEG、OxiPNG、WebP、AVIF 与 SVGO 引擎。
          <br className="hidden sm:inline" />
          所有运算均在你的设备本地完成，文件隐私百分百可控。
        </p>
      </div>

      {/* 主拖拽区域 */}
      <div
        onClick={triggerSelect}
        onDragEnter={handleDragEnter}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault()
            triggerSelect()
          }
        }}
        className={`group relative flex w-full cursor-pointer flex-col items-center justify-center rounded-3xl border-2 border-dashed px-6 py-14 text-center transition-all duration-200 sm:py-18 ${
          isDragging
            ? 'scale-[1.01] border-emerald-500 bg-emerald-50/90 shadow-xl shadow-emerald-500/10 dark:bg-emerald-950/40'
            : 'border-slate-300/90 bg-white shadow-sm hover:border-emerald-500/80 hover:bg-emerald-50/30 hover:shadow-md dark:border-slate-700/90 dark:bg-slate-900/80 dark:hover:border-emerald-500/70 dark:hover:bg-emerald-950/20'
        }`}
      >
        <input
          ref={inputRef}
          type="file"
          multiple
          accept="image/jpeg,image/png,image/webp,image/avif,image/svg+xml,.jpg,.jpeg,.png,.webp,.avif,.svg"
          onChange={handleInputChange}
          className="hidden"
        />

        <div
          className={`mb-5 flex h-16 w-16 items-center justify-center rounded-2xl transition-transform duration-200 ${
            isDragging
              ? 'scale-110 bg-emerald-600 text-white shadow-lg shadow-emerald-600/30'
              : 'bg-emerald-50 text-emerald-600 group-hover:scale-105 group-hover:bg-emerald-600 group-hover:text-white dark:bg-emerald-950/80 dark:text-emerald-400 dark:group-hover:bg-emerald-500 dark:group-hover:text-slate-950'
          }`}
        >
          <Upload className="h-7 w-7" />
        </div>

        <p className="text-base font-semibold text-slate-900 sm:text-lg dark:text-white">
          {isDragging ? '松开鼠标，立即开始本地瘦身' : '拖拽图片或文件夹到这里，或点击选择'}
        </p>

        <p className="mt-2 text-xs text-slate-500 sm:text-sm dark:text-slate-400">
          支持一次多选批量处理，也可以随时按{' '}
          <kbd className="rounded-md border border-slate-200 bg-slate-100 px-1.5 py-0.5 font-mono text-xs text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200">
            Ctrl + V
          </kbd>{' '}
          粘贴剪贴板图片
        </p>

        <div className="mt-6 flex flex-wrap items-center justify-center gap-2">
          {SUPPORTED_FORMATS.map((fmt) => (
            <span
              key={fmt}
              className="rounded-lg border border-slate-200/80 bg-slate-50 px-2.5 py-1 text-xs font-semibold tracking-wide text-slate-600 dark:border-slate-700/80 dark:bg-slate-800/80 dark:text-slate-300"
            >
              {fmt}
            </span>
          ))}
        </div>
      </div>

      {/* 底部 3 个亮点卡片 */}
      <div className="mt-10 grid w-full grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="flex items-start gap-3 rounded-2xl border border-slate-200/70 bg-white/80 p-4 dark:border-slate-800/80 dark:bg-slate-900/60">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600 dark:bg-emerald-950/70 dark:text-emerald-400">
            <Cpu className="h-4.5 w-4.5" />
          </div>
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              多线程本地算力
            </h3>
            <p className="mt-1 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
              独立 Web Worker 池并发处理，几十张大图同时压缩也不卡界面。
            </p>
          </div>
        </div>

        <div className="flex items-start gap-3 rounded-2xl border border-slate-200/70 bg-white/80 p-4 dark:border-slate-800/80 dark:bg-slate-900/60">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-sky-50 text-sky-600 dark:bg-sky-950/70 dark:text-sky-400">
            <SplitSquareHorizontal className="h-4.5 w-4.5" />
          </div>
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              前后画质拉杆对比
            </h3>
            <p className="mt-1 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
              点击任意结果支持放大至 200% 分屏核对细节，满意再导出。
            </p>
          </div>
        </div>

        <div className="flex items-start gap-3 rounded-2xl border border-slate-200/70 bg-white/80 p-4 dark:border-slate-800/80 dark:bg-slate-900/60">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-violet-50 text-violet-600 dark:bg-violet-950/70 dark:text-violet-400">
            <Archive className="h-4.5 w-4.5" />
          </div>
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              智能防变大 & 一键打包
            </h3>
            <p className="mt-1 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
              压缩后未缩小自动保留原图，全部完成支持单下或秒打 ZIP 包。
            </p>
          </div>
        </div>
      </div>
    </section>
  )
}
