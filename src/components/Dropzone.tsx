import { useRef, useState } from 'react'
import {
  Archive,
  Cpu,
  FolderUp,
  ImagePlus,
  SplitSquareHorizontal,
  Upload,
} from 'lucide-react'
import {
  PRESET_CONFIGS,
  type OutputFormatOption,
  type PresetKey,
} from '../engines/types'
import { useTaskStore } from '../store/useTaskStore'
import { extractFilesFromDataTransfer } from '../utils/files'

interface DropzoneProps {
  variant: 'hero' | 'compact'
  onFilesAdded: (files: File[]) => void
}

const SUPPORTED_FORMATS = ['JPG', 'PNG', 'WebP', 'AVIF', 'SVG']

const QUICK_FORMATS: Array<{ value: OutputFormatOption; label: string }> = [
  { value: 'original', label: '原格式' },
  { value: 'webp', label: 'WebP' },
  { value: 'avif', label: 'AVIF' },
  { value: 'jpeg', label: 'JPG' },
  { value: 'png', label: 'PNG' },
]

export function Dropzone({ variant, onFilesAdded }: DropzoneProps) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [isDragging, setIsDragging] = useState(false)
  const dragDepthRef = useRef(0)

  const options = useTaskStore((s) => s.options)
  const applyPreset = useTaskStore((s) => s.applyPreset)
  const updateOptions = useTaskStore((s) => s.updateOptions)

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
    // 工作台模式的文件拖放由 App.tsx 的全屏 window 监听器统一接管，此处不拦截冒泡，避免全屏拖拽蒙层卡死
    return (
      <div
        onClick={triggerSelect}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault()
            triggerSelect()
          }
        }}
        className="group flex cursor-pointer items-center justify-center gap-2.5 rounded-2xl border-2 border-dashed border-slate-200/90 bg-white/70 px-4 py-3.5 text-xs text-slate-500 transition-all hover:border-emerald-400/80 hover:bg-emerald-50/30 hover:text-slate-700 sm:text-sm dark:border-slate-800 dark:bg-slate-900/50 dark:text-slate-400 dark:hover:border-emerald-500/60 dark:hover:bg-emerald-950/20 dark:hover:text-slate-200"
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
          拖入更多图片或文件夹，点击添加，或直接{' '}
          <kbd className="rounded border border-slate-300 bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
            Ctrl+V
          </kbd>{' '}
          粘贴截图
        </span>
      </div>
    )
  }

  return (
    <section className="mx-auto flex w-full max-w-4xl flex-col items-center py-5 sm:py-9">
      {/* 精炼 Hero 文案 */}
      <div className="mb-6 text-center sm:mb-7">
        <h1 className="text-3xl font-extrabold tracking-tight text-slate-900 sm:text-4xl lg:text-[42px] dark:text-white">
          让图片轻装上阵，
          <span className="bg-gradient-to-r from-emerald-600 to-teal-500 bg-clip-text text-transparent dark:from-emerald-400 dark:to-teal-300">
            不离开浏览器
          </span>
        </h1>
        <p className="mx-auto mt-2.5 max-w-2xl text-sm text-slate-500 sm:text-base dark:text-slate-400">
          内置 MozJPEG、OxiPNG、WebP、AVIF 与 SVGO 本地引擎，拖入即压、零上传等待。
        </p>
      </div>

      {/* 上传前快捷预设栏：让人可以在拖图前就顺手定好强度与格式 */}
      <div className="mb-4 flex w-full flex-wrap items-center justify-center gap-x-4 gap-y-2.5 rounded-2xl border border-slate-200/80 bg-white/90 px-4 py-2.5 shadow-2xs dark:border-slate-800/80 dark:bg-slate-900/80">
        <div className="flex items-center gap-1.5">
          <span className="text-xs font-medium text-slate-400 dark:text-slate-500">
            强度
          </span>
          <div className="flex items-center gap-1 rounded-xl bg-slate-100/90 p-0.5 dark:bg-slate-800/90">
            {(
              Object.keys(PRESET_CONFIGS) as Array<Exclude<PresetKey, 'custom'>>
            ).map((key) => {
              const active = options.preset === key
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => applyPreset(key)}
                  className={`cursor-pointer rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                    active
                      ? 'bg-white text-emerald-700 shadow-2xs dark:bg-slate-700 dark:text-emerald-300'
                      : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
                  }`}
                >
                  {PRESET_CONFIGS[key].label.slice(0, 2)}
                </button>
              )
            })}
            {options.preset === 'custom' && (
              <span className="rounded-lg bg-white px-2.5 py-1 font-mono text-xs font-semibold text-emerald-700 shadow-2xs dark:bg-slate-700 dark:text-emerald-300">
                自定义 {options.quality}%
              </span>
            )}
          </div>
        </div>

        <span className="hidden h-4 w-px bg-slate-200 sm:block dark:bg-slate-800" />

        <div className="flex items-center gap-1.5">
          <span className="text-xs font-medium text-slate-400 dark:text-slate-500">
            输出
          </span>
          <div className="flex flex-wrap items-center gap-1 rounded-xl bg-slate-100/90 p-0.5 dark:bg-slate-800/90">
            {QUICK_FORMATS.map((fmt) => {
              const active = options.outputFormat === fmt.value
              return (
                <button
                  key={fmt.value}
                  type="button"
                  onClick={() => updateOptions({ outputFormat: fmt.value })}
                  className={`cursor-pointer rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                    active
                      ? 'bg-white text-emerald-700 shadow-2xs dark:bg-slate-700 dark:text-emerald-300'
                      : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
                  }`}
                >
                  {fmt.label}
                </button>
              )
            })}
          </div>
        </div>
      </div>

      {/* 主拖拽上传区 */}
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
        className={`group relative flex w-full cursor-pointer flex-col items-center justify-center rounded-3xl border-2 border-dashed px-6 py-11 text-center transition-all duration-200 sm:py-14 ${
          isDragging
            ? 'scale-[1.01] border-emerald-500 bg-emerald-50/90 shadow-xl shadow-emerald-500/10 dark:bg-emerald-950/40'
            : 'border-slate-300/90 bg-white shadow-sm hover:border-emerald-500/80 hover:bg-emerald-50/25 hover:shadow-md dark:border-slate-700/90 dark:bg-slate-900/80 dark:hover:border-emerald-500/70 dark:hover:bg-emerald-950/20'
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
          className={`mb-4 flex h-14 w-14 items-center justify-center rounded-2xl transition-transform duration-200 ${
            isDragging
              ? 'scale-110 bg-emerald-600 text-white shadow-lg shadow-emerald-600/30'
              : 'bg-emerald-50 text-emerald-600 group-hover:scale-105 group-hover:bg-emerald-600 group-hover:text-white dark:bg-emerald-950/80 dark:text-emerald-400 dark:group-hover:bg-emerald-500 dark:group-hover:text-slate-950'
          }`}
        >
          <Upload className="h-6 w-6" />
        </div>

        <p className="text-base font-bold text-slate-900 sm:text-lg dark:text-white">
          {isDragging ? '松开鼠标，立即开始本地瘦身' : '拖拽图片或整个文件夹到这里'}
        </p>

        <div className="mt-4 flex flex-wrap items-center justify-center gap-3">
          <span className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm shadow-emerald-600/20 transition group-hover:bg-emerald-700 dark:bg-emerald-500 dark:text-slate-950 dark:group-hover:bg-emerald-400">
            <FolderUp className="h-4 w-4" />
            选择本地图片
          </span>
          <span className="text-xs text-slate-500 sm:text-sm dark:text-slate-400">
            或直接按{' '}
            <kbd className="rounded-md border border-slate-200 bg-slate-100 px-1.5 py-0.5 font-mono text-xs text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200">
              Ctrl + V
            </kbd>{' '}
            粘贴截图
          </span>
        </div>

        <div className="mt-5 flex flex-wrap items-center justify-center gap-1.5">
          {SUPPORTED_FORMATS.map((fmt) => (
            <span
              key={fmt}
              className="rounded-md border border-slate-200/80 bg-slate-50 px-2 py-0.5 text-[11px] font-semibold tracking-wide text-slate-500 dark:border-slate-700/80 dark:bg-slate-800/80 dark:text-slate-400"
            >
              {fmt}
            </span>
          ))}
        </div>
      </div>

      {/* 底部 3 个亮点卡片 */}
      <div className="mt-6 grid w-full grid-cols-1 gap-3.5 sm:grid-cols-3">
        <div className="flex items-start gap-3 rounded-2xl border border-slate-200/70 bg-white/80 p-3.5 dark:border-slate-800/80 dark:bg-slate-900/60">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600 dark:bg-emerald-950/70 dark:text-emerald-400">
            <Cpu className="h-4 w-4" />
          </div>
          <div>
            <h3 className="text-xs font-bold text-slate-900 sm:text-sm dark:text-white">
              多线程本地算力
            </h3>
            <p className="mt-0.5 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
              Web Worker 并发处理，批量大图也不卡顿。
            </p>
          </div>
        </div>

        <div className="flex items-start gap-3 rounded-2xl border border-slate-200/70 bg-white/80 p-3.5 dark:border-slate-800/80 dark:bg-slate-900/60">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-sky-50 text-sky-600 dark:bg-sky-950/70 dark:text-sky-400">
            <SplitSquareHorizontal className="h-4 w-4" />
          </div>
          <div>
            <h3 className="text-xs font-bold text-slate-900 sm:text-sm dark:text-white">
              前后画质拉杆对比
            </h3>
            <p className="mt-0.5 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
              放大至 200% 核对细节，支持复制直接粘贴。
            </p>
          </div>
        </div>

        <div className="flex items-start gap-3 rounded-2xl border border-slate-200/70 bg-white/80 p-3.5 dark:border-slate-800/80 dark:bg-slate-900/60">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-violet-50 text-violet-600 dark:bg-violet-950/70 dark:text-violet-400">
            <Archive className="h-4 w-4" />
          </div>
          <div>
            <h3 className="text-xs font-bold text-slate-900 sm:text-sm dark:text-white">
              智能防变大 & 秒打 ZIP
            </h3>
            <p className="mt-0.5 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
              体积反增自动留原图，多图一键打包导出。
            </p>
          </div>
        </div>
      </div>
    </section>
  )
}
