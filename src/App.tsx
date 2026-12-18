import { useEffect, useRef, useState } from 'react'
import { AlertTriangle, CheckCircle2, Info, Upload, X } from 'lucide-react'
import { CompareModal } from './components/CompareModal'
import { Dropzone } from './components/Dropzone'
import { FileTaskList } from './components/FileTaskList'
import { Header } from './components/Header'
import { SettingsPanel } from './components/SettingsPanel'
import { SummaryBar } from './components/SummaryBar'
import { useTaskStore } from './store/useTaskStore'
import {
  extractFilesFromDataTransfer,
  extractImagesFromClipboard,
} from './utils/files'
import { throttle } from './utils/timing'

function getInitialTheme(): 'light' | 'dark' {
  if (typeof window === 'undefined') return 'light'
  try {
    const saved = window.localStorage.getItem('minit-theme')
    if (saved === 'light' || saved === 'dark') return saved
  } catch {
    // 隐私模式或受限环境可能禁止访问 localStorage
  }
  return 'light'
}

export function App() {
  const tasks = useTaskStore((s) => s.tasks)
  const notice = useTaskStore((s) => s.notice)
  const addFiles = useTaskStore((s) => s.addFiles)
  const clearNotice = useTaskStore((s) => s.clearNotice)

  const [theme, setTheme] = useState<'light' | 'dark'>(getInitialTheme)
  const [globalDragging, setGlobalDragging] = useState(false)
  const dragCounterRef = useRef(0)

  const hasTasks = tasks.length > 0

  // 同步 dark class 与本地存储
  useEffect(() => {
    const root = document.documentElement
    if (theme === 'dark') {
      root.classList.add('dark')
    } else {
      root.classList.remove('dark')
    }
    try {
      window.localStorage.setItem('minit-theme', theme)
    } catch {
      // 忽略存储权限异常
    }
  }, [theme])

  // 全局 Ctrl+V 粘贴图片支持（400ms 首触发节流，防止按住 Ctrl+V 稍久误粘贴多份重复截图）
  useEffect(() => {
    const throttledPasteAdd = throttle(
      (files: File[]) => addFiles(files),
      400,
      { leading: true, trailing: false }
    )

    const handlePaste = (e: ClipboardEvent) => {
      const target = e.target as HTMLElement | null
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable)
      ) {
        return
      }
      const files = extractImagesFromClipboard(e.clipboardData)
      if (files.length > 0) {
        e.preventDefault()
        throttledPasteAdd(files)
      }
    }
    window.addEventListener('paste', handlePaste)
    return () => {
      window.removeEventListener('paste', handlePaste)
      throttledPasteAdd.cancel()
    }
  }, [addFiles])

  // 全局文件拖拽保护与工作台全屏拖入支持（防止浏览器直接打开拖入的图片，同时避免蒙层卡死）
  useEffect(() => {
    const resetDragging = () => {
      dragCounterRef.current = 0
      setGlobalDragging(false)
    }

    const onDragEnter = (e: DragEvent) => {
      if (!e.dataTransfer?.types.includes('Files')) return
      e.preventDefault()
      if (!hasTasks) return
      dragCounterRef.current += 1
      setGlobalDragging(true)
    }
    const onDragOver = (e: DragEvent) => {
      if (!e.dataTransfer?.types.includes('Files')) return
      e.preventDefault()
      if (e.dataTransfer) {
        e.dataTransfer.dropEffect = 'copy'
      }
    }
    const onDragLeave = (e: DragEvent) => {
      if (!e.dataTransfer?.types.includes('Files')) return
      e.preventDefault()
      if (!hasTasks) return
      dragCounterRef.current -= 1
      if (dragCounterRef.current <= 0) {
        resetDragging()
      }
    }
    const onDrop = async (e: DragEvent) => {
      if (!e.dataTransfer?.types.includes('Files')) return
      e.preventDefault()
      resetDragging()
      const files = await extractFilesFromDataTransfer(e.dataTransfer)
      if (files.length > 0) addFiles(files)
    }

    window.addEventListener('dragenter', onDragEnter)
    window.addEventListener('dragover', onDragOver)
    window.addEventListener('dragleave', onDragLeave)
    window.addEventListener('drop', onDrop)
    window.addEventListener('dragend', resetDragging)
    window.addEventListener('blur', resetDragging)
    return () => {
      window.removeEventListener('dragenter', onDragEnter)
      window.removeEventListener('dragover', onDragOver)
      window.removeEventListener('dragleave', onDragLeave)
      window.removeEventListener('drop', onDrop)
      window.removeEventListener('dragend', resetDragging)
      window.removeEventListener('blur', resetDragging)
    }
  }, [hasTasks, addFiles])

  return (
    <div className="flex min-h-screen flex-col">
      <Header
        theme={theme}
        onToggleTheme={() =>
          setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))
        }
      />

      {/* 轻量通知条 */}
      {notice && (
        <div className="pointer-events-none fixed bottom-5 right-5 z-40 max-w-sm">
          <div
            className={`pointer-events-auto flex items-center gap-2.5 rounded-2xl border px-4 py-3 text-xs font-medium shadow-lg backdrop-blur-md ${
              notice.tone === 'warning'
                ? 'border-amber-200 bg-amber-50/95 text-amber-800 dark:border-amber-800/80 dark:bg-amber-950/90 dark:text-amber-200'
                : notice.tone === 'success'
                  ? 'border-emerald-200 bg-emerald-50/95 text-emerald-800 dark:border-emerald-800/80 dark:bg-emerald-950/90 dark:text-emerald-200'
                  : 'border-slate-200 bg-white/95 text-slate-700 dark:border-slate-700 dark:bg-slate-900/95 dark:text-slate-200'
            }`}
          >
            {notice.tone === 'warning' ? (
              <AlertTriangle className="h-4 w-4 shrink-0 text-amber-500" />
            ) : notice.tone === 'success' ? (
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-500" />
            ) : (
              <Info className="h-4 w-4 shrink-0 text-sky-500" />
            )}
            <span className="leading-snug">{notice.text}</span>
            <button
              type="button"
              onClick={clearNotice}
              aria-label="关闭提示"
              className="ml-1 cursor-pointer rounded-md p-0.5 opacity-60 transition hover:opacity-100"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* 主内容区域 */}
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6 lg:px-8">
        {!hasTasks ? (
          <Dropzone variant="hero" onFilesAdded={addFiles} />
        ) : (
          <div className="space-y-4">
            <SummaryBar />

            {/* 符合人体工学的“左内容列表 + 右属性调节”布局 */}
            <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_316px]">
              <div className="order-2 space-y-3 lg:order-1">
                <FileTaskList />
                <Dropzone variant="compact" onFilesAdded={addFiles} />
              </div>

              <div className="order-1 lg:order-2">
                <SettingsPanel />
              </div>
            </div>
          </div>
        )}
      </main>

      {/* 极简页脚 */}
      <footer className="border-t border-slate-200/70 py-5 text-center text-xs text-slate-400 dark:border-slate-800/70 dark:text-slate-500">
        <div className="mx-auto flex max-w-7xl flex-col items-center justify-between gap-2 px-4 sm:flex-row sm:px-6 lg:px-8">
          <span>Minit · 极简文件瘦身工具</span>
          <span>Phase 1 浏览器本地 WASM 引擎 · 文件不离开当前设备</span>
        </div>
      </footer>

      {/* 工作台全屏拖拽蒙层 */}
      {globalDragging && (
        <div className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-emerald-950/35 backdrop-blur-xs">
          <div className="flex flex-col items-center gap-3 rounded-3xl border-2 border-dashed border-emerald-400 bg-white/95 px-10 py-8 text-center shadow-2xl dark:bg-slate-900/95">
            <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-600 text-white">
              <Upload className="h-7 w-7" />
            </div>
            <p className="text-base font-bold text-slate-900 dark:text-white">
              松开鼠标，添加到 Minit 瘦身队列
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              支持 JPG / PNG / WebP / AVIF / SVG 及文件夹批量导入
            </p>
          </div>
        </div>
      )}

      <CompareModal />
    </div>
  )
}

export default App
