import { FileText, Film, Image as ImageIcon, Moon, ShieldCheck, Sun } from 'lucide-react'
import { useTaskStore } from '../store/useTaskStore'
import { BrandLogo } from './BrandLogo'

interface HeaderProps {
  theme: 'light' | 'dark'
  onToggleTheme: () => void
}

export function Header({ theme, onToggleTheme }: HeaderProps) {
  const showNotice = useTaskStore((s) => s.showNotice)

  return (
    <header className="sticky top-0 z-30 border-b border-slate-200/80 bg-white/85 backdrop-blur-md dark:border-slate-800/80 dark:bg-slate-950/85">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
        {/* Logo */}
        <div className="flex items-center gap-2.5">
          <BrandLogo className="h-9 w-9 shrink-0 drop-shadow-xs" />
          <div className="flex items-baseline gap-2">
            <span className="text-lg font-bold tracking-tight text-slate-900 dark:text-white">
              Minit
            </span>
            <span className="hidden text-xs font-medium text-slate-400 sm:inline">
              文件瘦身
            </span>
          </div>
        </div>

        {/* 格式模块导航（预留 Phase 2 扩展入口） */}
        <nav
          aria-label="瘦身类型切换"
          className="hidden items-center gap-1 rounded-full border border-slate-200/80 bg-slate-100/80 p-1 dark:border-slate-800 dark:bg-slate-900/90 md:flex"
        >
          <button
            type="button"
            className="flex items-center gap-1.5 rounded-full bg-white px-3.5 py-1.5 text-xs font-semibold text-emerald-700 shadow-xs dark:bg-slate-800 dark:text-emerald-400"
          >
            <ImageIcon className="h-3.5 w-3.5" />
            图片瘦身
          </button>
          <button
            type="button"
            onClick={() =>
              showNotice('info', 'PDF 深度瘦身将在 Phase 2（服务端异步队列）上线')
            }
            className="flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-medium text-slate-500 transition hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
          >
            <FileText className="h-3.5 w-3.5" />
            PDF
            <span className="rounded bg-slate-200/80 px-1.5 py-0.5 text-[10px] text-slate-500 dark:bg-slate-800 dark:text-slate-400">
              规划中
            </span>
          </button>
          <button
            type="button"
            onClick={() =>
              showNotice('info', '音视频瘦身将在 Phase 2（服务端异步队列）上线')
            }
            className="flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-medium text-slate-500 transition hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
          >
            <Film className="h-3.5 w-3.5" />
            视频
            <span className="rounded bg-slate-200/80 px-1.5 py-0.5 text-[10px] text-slate-500 dark:bg-slate-800 dark:text-slate-400">
              规划中
            </span>
          </button>
        </nav>

        {/* 右侧隐私状态与主题切换 */}
        <div className="flex items-center gap-2.5">
          <div
            title="所有图片均在浏览器 WebAssembly 中本地处理，不会上传到任何服务器"
            className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200/80 bg-emerald-50/90 px-3 py-1 text-xs font-medium text-emerald-700 dark:border-emerald-900/70 dark:bg-emerald-950/60 dark:text-emerald-300"
          >
            <span className="relative flex h-2 w-2">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
              <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500" />
            </span>
            <ShieldCheck className="h-3.5 w-3.5 hidden sm:block" />
            <span>100% 本地处理</span>
          </div>

          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={theme === 'dark' ? '切换浅色模式' : '切换深色模式'}
            className="flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200/80 bg-white text-slate-600 transition hover:border-slate-300 hover:text-slate-900 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:border-slate-700 dark:hover:text-white cursor-pointer"
          >
            {theme === 'dark' ? (
              <Sun className="h-4 w-4" />
            ) : (
              <Moon className="h-4 w-4" />
            )}
          </button>
        </div>
      </div>
    </header>
  )
}
