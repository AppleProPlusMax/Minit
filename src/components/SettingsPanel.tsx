import { useEffect, useMemo, useState } from 'react'
import {
  ChevronDown,
  RefreshCw,
  SlidersHorizontal,
  Sparkles,
} from 'lucide-react'
import {
  PRESET_CONFIGS,
  type OutputFormatOption,
  type PresetKey,
} from '../engines/types'
import { AUTO_RECOMPRESS_LIMIT, useTaskStore } from '../store/useTaskStore'
import { throttle } from '../utils/timing'

const FORMAT_OPTIONS: Array<{ value: OutputFormatOption; label: string; hint?: string }> = [
  { value: 'original', label: '原格式' },
  { value: 'webp', label: 'WebP', hint: '推荐' },
  { value: 'avif', label: 'AVIF', hint: '最小' },
  { value: 'jpeg', label: 'JPG' },
  { value: 'png', label: 'PNG' },
]

const QUICK_MAX_WIDTHS = [
  { label: '不限', value: null },
  { label: '1920', value: 1920 },
  { label: '1280', value: 1280 },
  { label: '800', value: 800 },
]

export function SettingsPanel() {
  const taskCount = useTaskStore((s) => s.tasks.length)
  const options = useTaskStore((s) => s.options)
  const optionsDirty = useTaskStore((s) => s.optionsDirty)
  const appendSuffix = useTaskStore((s) => s.appendFilenameSuffix)
  const updateOptions = useTaskStore((s) => s.updateOptions)
  const applyPreset = useTaskStore((s) => s.applyPreset)
  const setAppendSuffix = useTaskStore((s) => s.setAppendFilenameSuffix)
  const recompressAll = useTaskStore((s) => s.recompressAll)

  // 低频进阶选项默认折叠，降低认知负担
  const [advancedOpen, setAdvancedOpen] = useState(false)
  // 移动端默认收起整个参数面板，避免把图片列表挤出首屏
  const [mobileExpanded, setMobileExpanded] = useState(false)
  // 本地输入框草稿，防止输入中间态（例如 "1" / "8"）误将图片压成极小尺寸
  const [widthDraft, setWidthDraft] = useState(() =>
    options.maxWidth ? String(options.maxWidth) : ''
  )
  const [heightDraft, setHeightDraft] = useState(() =>
    options.maxHeight ? String(options.maxHeight) : ''
  )

  useEffect(() => {
    setWidthDraft(options.maxWidth ? String(options.maxWidth) : '')
  }, [options.maxWidth])

  useEffect(() => {
    setHeightDraft(options.maxHeight ? String(options.maxHeight) : '')
  }, [options.maxHeight])

  const autoApplyEnabled = taskCount <= AUTO_RECOMPRESS_LIMIT

  const throttledApplyAll = useMemo(
    () =>
      throttle(() => recompressAll(), 450, {
        leading: true,
        trailing: false,
      }),
    [recompressAll]
  )

  useEffect(() => {
    return () => throttledApplyAll.cancel()
  }, [throttledApplyAll])

  const handleNumberInput = (
    field: 'maxWidth' | 'maxHeight',
    raw: string
  ) => {
    // 仅允许纯数字输入
    const digitsOnly = raw.replace(/[^\d]/g, '')
    if (field === 'maxWidth') {
      setWidthDraft(digitsOnly)
    } else {
      setHeightDraft(digitsOnly)
    }

    if (!digitsOnly) {
      updateOptions({ [field]: null }, { debounce: true })
      return
    }
    const parsed = parseInt(digitsOnly, 10)
    // 最小有效边长 16px，避免键入 "1" -> "12" -> "1280" 途中误压成 1px
    if (!Number.isNaN(parsed) && parsed >= 16) {
      updateOptions({ [field]: Math.min(16384, parsed) }, { debounce: true })
    }
  }

  const handleNumberBlur = (field: 'maxWidth' | 'maxHeight') => {
    const draft = field === 'maxWidth' ? widthDraft : heightDraft
    if (!draft) {
      if (options[field] !== null) {
        updateOptions({ [field]: null })
      }
      return
    }
    const parsed = parseInt(draft, 10)
    if (Number.isNaN(parsed) || parsed < 16) {
      // 小于 16 的非法输入在失焦时回退到当前生效值
      const fallback = options[field] ? String(options[field]) : ''
      if (field === 'maxWidth') setWidthDraft(fallback)
      else setHeightDraft(fallback)
      return
    }
    const clamped = Math.min(16384, parsed)
    if (field === 'maxWidth') setWidthDraft(String(clamped))
    else setHeightDraft(String(clamped))
    if (options[field] !== clamped) {
      updateOptions({ [field]: clamped })
    }
  }

  // 生成折叠态的高级选项摘要标签
  const activeAdvancedBadges: string[] = []
  if (options.maxWidth || options.maxHeight) {
    const dim = [
      options.maxWidth ? `宽≤${options.maxWidth}` : '',
      options.maxHeight ? `高≤${options.maxHeight}` : '',
    ]
      .filter(Boolean)
      .join(' ')
    activeAdvancedBadges.push(dim)
  }
  if (options.stripMetadata) activeAdvancedBadges.push('去 EXIF')
  if (options.keepOriginalIfLarger) activeAdvancedBadges.push('防变大')
  if (appendSuffix) activeAdvancedBadges.push('.minit')

  const currentFormatLabel =
    FORMAT_OPTIONS.find((f) => f.value === options.outputFormat)?.label ?? '原格式'

  return (
    <aside className="rounded-2xl border border-slate-200/80 bg-white shadow-2xs dark:border-slate-800/80 dark:bg-slate-900/90 lg:sticky lg:top-22">
      {/* 标题栏（移动端可点击展开/收起，桌面端常驻展开） */}
      <button
        type="button"
        onClick={() => setMobileExpanded((prev) => !prev)}
        className="flex w-full items-center justify-between px-5 py-4 text-left lg:cursor-default"
      >
        <div className="flex items-center gap-2">
          <SlidersHorizontal className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
          <h2 className="text-sm font-bold text-slate-900 dark:text-white">
            压缩设置
          </h2>
          <span className="text-xs text-slate-400 lg:hidden">
            {options.quality}% · {currentFormatLabel}
          </span>
        </div>

        <div className="flex items-center gap-2">
          {optionsDirty ? (
            <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-700 dark:bg-amber-950/80 dark:text-amber-300">
              待应用
            </span>
          ) : autoApplyEnabled ? (
            <span className="hidden items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 sm:inline-flex dark:bg-emerald-950/70 dark:text-emerald-300">
              <Sparkles className="h-2.5 w-2.5" />
              调整即生效
            </span>
          ) : null}
          <ChevronDown
            className={`h-4 w-4 text-slate-400 transition-transform lg:hidden ${
              mobileExpanded ? 'rotate-180' : ''
            }`}
          />
        </div>
      </button>

      {/* 参数表单主体 */}
      <div
        className={`${
          mobileExpanded ? 'block' : 'hidden'
        } border-t border-slate-100 px-5 pb-5 pt-4 lg:block lg:border-t-0 lg:pt-0 dark:border-slate-800/80`}
      >
        <div className="space-y-5">
          {/* 1. 强度预设 */}
          <div>
            <label className="mb-2 block text-xs font-semibold text-slate-600 dark:text-slate-300">
              压缩强度
            </label>
            <div className="grid grid-cols-3 gap-1.5 rounded-xl bg-slate-100/90 p-1 dark:bg-slate-800/80">
              {(
                Object.keys(PRESET_CONFIGS) as Array<Exclude<PresetKey, 'custom'>>
              ).map((key) => {
                const cfg = PRESET_CONFIGS[key]
                const active = options.preset === key
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => applyPreset(key)}
                    className={`cursor-pointer rounded-lg px-2 py-1.5 text-center transition ${
                      active
                        ? 'bg-white text-emerald-700 shadow-xs dark:bg-slate-900 dark:text-emerald-400'
                        : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                    }`}
                  >
                    <div className="text-xs font-semibold">{cfg.label.slice(0, 2)}</div>
                    <div className="text-[10px] opacity-70">{cfg.quality}%</div>
                  </button>
                )
              })}
            </div>
          </div>

          {/* 2. 画质微调滑块 */}
          <div>
            <div className="mb-2 flex items-center justify-between">
              <label
                htmlFor="quality-slider"
                className="text-xs font-semibold text-slate-600 dark:text-slate-300"
              >
                精细画质
              </label>
              <span className="rounded-md bg-emerald-50 px-2 py-0.5 font-mono text-xs font-bold text-emerald-700 dark:bg-emerald-950/80 dark:text-emerald-300">
                {options.quality}%
              </span>
            </div>
            <div className="relative flex items-center">
              <div className="pointer-events-none absolute inset-x-0 h-1.5 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700">
                <div
                  className="h-full bg-emerald-500 transition-all"
                  style={{ width: `${((options.quality - 10) / 90) * 100}%` }}
                />
              </div>
              <input
                id="quality-slider"
                type="range"
                min={10}
                max={100}
                step={1}
                value={options.quality}
                onChange={(e) =>
                  updateOptions(
                    { quality: parseInt(e.target.value, 10) },
                    { debounce: true }
                  )
                }
                className="minit-range relative z-10 w-full"
              />
            </div>
            <div className="mt-1.5 flex justify-between text-[10px] text-slate-400">
              <span>更小体积</span>
              <span>PNG 98+ 纯无损</span>
              <span>更高画质</span>
            </div>
          </div>

          {/* 3. 输出格式 */}
          <div>
            <label className="mb-2 block text-xs font-semibold text-slate-600 dark:text-slate-300">
              输出格式
            </label>
            <div className="grid grid-cols-3 gap-1.5">
              {FORMAT_OPTIONS.map((fmt) => {
                const active = options.outputFormat === fmt.value
                return (
                  <button
                    key={fmt.value}
                    type="button"
                    onClick={() => updateOptions({ outputFormat: fmt.value })}
                    className={`relative flex cursor-pointer items-center justify-center gap-1 rounded-xl border px-2.5 py-2 text-xs font-semibold transition ${
                      active
                        ? 'border-emerald-500 bg-emerald-50/90 text-emerald-700 dark:border-emerald-500/80 dark:bg-emerald-950/60 dark:text-emerald-300'
                        : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:border-slate-700'
                    }`}
                  >
                    <span>{fmt.label}</span>
                    {fmt.hint && (
                      <span className="rounded bg-emerald-600/10 px-1 text-[9px] font-bold text-emerald-700 dark:bg-emerald-400/15 dark:text-emerald-300">
                        {fmt.hint}
                      </span>
                    )}
                  </button>
                )
              })}
            </div>
            {options.outputFormat !== 'original' && (
              <p className="mt-1.5 text-[11px] text-slate-400 dark:text-slate-500">
                SVG 矢量图将自动保持原格式精简
              </p>
            )}
          </div>

          {/* 4. 可折叠高级选项（低频项收纳，避免干扰主流程） */}
          <div className="border-t border-slate-100 pt-3.5 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setAdvancedOpen((prev) => !prev)}
              className="flex w-full cursor-pointer items-center justify-between py-1 text-left"
            >
              <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                高级选项（尺寸 / EXIF / 命名）
              </span>
              <ChevronDown
                className={`h-4 w-4 text-slate-400 transition-transform ${
                  advancedOpen ? 'rotate-180' : ''
                }`}
              />
            </button>

            {!advancedOpen && activeAdvancedBadges.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {activeAdvancedBadges.map((badge) => (
                  <span
                    key={badge}
                    className="rounded-md bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-500 dark:bg-slate-800 dark:text-slate-400"
                  >
                    {badge}
                  </span>
                ))}
              </div>
            )}

            {advancedOpen && (
              <div className="mt-3.5 space-y-4">
                {/* 尺寸限制 */}
                <div>
                  <div className="mb-1.5 flex items-center justify-between">
                    <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
                      等比缩小上限
                    </span>
                    <span className="text-[10px] text-slate-400">不放大原图</span>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div className="relative">
                      <input
                        type="text"
                        inputMode="numeric"
                        placeholder="最大宽度"
                        value={widthDraft}
                        onChange={(e) =>
                          handleNumberInput('maxWidth', e.target.value)
                        }
                        onBlur={() => handleNumberBlur('maxWidth')}
                        className="w-full rounded-xl border border-slate-200 bg-slate-50/70 py-1.5 pl-2.5 pr-7 text-xs font-medium text-slate-800 placeholder:text-slate-400 focus:border-emerald-500 focus:bg-white focus:outline-none dark:border-slate-700/80 dark:bg-slate-800/60 dark:text-slate-100 dark:focus:border-emerald-500 dark:focus:bg-slate-900"
                      />
                      <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-[10px] text-slate-400">
                        px
                      </span>
                    </div>

                    <div className="relative">
                      <input
                        type="text"
                        inputMode="numeric"
                        placeholder="最大高度"
                        value={heightDraft}
                        onChange={(e) =>
                          handleNumberInput('maxHeight', e.target.value)
                        }
                        onBlur={() => handleNumberBlur('maxHeight')}
                        className="w-full rounded-xl border border-slate-200 bg-slate-50/70 py-1.5 pl-2.5 pr-7 text-xs font-medium text-slate-800 placeholder:text-slate-400 focus:border-emerald-500 focus:bg-white focus:outline-none dark:border-slate-700/80 dark:bg-slate-800/60 dark:text-slate-100 dark:focus:border-emerald-500 dark:focus:bg-slate-900"
                      />
                      <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-[10px] text-slate-400">
                        px
                      </span>
                    </div>
                  </div>

                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {QUICK_MAX_WIDTHS.map((preset) => {
                      const active =
                        options.maxWidth === preset.value &&
                        options.maxHeight === null
                      return (
                        <button
                          key={preset.label}
                          type="button"
                          onClick={() =>
                            updateOptions({
                              maxWidth: preset.value,
                              maxHeight: null,
                            })
                          }
                          className={`cursor-pointer rounded-lg px-2 py-1 text-[11px] font-medium transition ${
                            active
                              ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                              : 'bg-slate-100 text-slate-600 hover:bg-slate-200/80 dark:bg-slate-800 dark:text-slate-400 dark:hover:bg-slate-700'
                          }`}
                        >
                          {preset.value ? `宽≤${preset.label}` : preset.label}
                        </button>
                      )
                    })}
                  </div>
                </div>

                {/* 开关列表 */}
                <div className="space-y-3 border-t border-slate-100 pt-3 dark:border-slate-800">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="text-xs font-medium text-slate-700 dark:text-slate-200">
                        移除 EXIF 隐私信息
                      </div>
                      <div className="text-[11px] text-slate-400">
                        清除拍摄设备、GPS 定位等
                      </div>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={options.stripMetadata}
                      onClick={() =>
                        updateOptions({ stripMetadata: !options.stripMetadata })
                      }
                      className={`relative mt-0.5 inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full transition-colors ${
                        options.stripMetadata
                          ? 'bg-emerald-600 dark:bg-emerald-500'
                          : 'bg-slate-200 dark:bg-slate-700'
                      }`}
                    >
                      <span
                        className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow-xs transition-transform ${
                          options.stripMetadata
                            ? 'translate-x-4.5'
                            : 'translate-x-1'
                        }`}
                      />
                    </button>
                  </div>

                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="text-xs font-medium text-slate-700 dark:text-slate-200">
                        防变大智能兜底
                      </div>
                      <div className="text-[11px] text-slate-400">
                        未缩小则自动保留原文件
                      </div>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={options.keepOriginalIfLarger}
                      onClick={() =>
                        updateOptions({
                          keepOriginalIfLarger: !options.keepOriginalIfLarger,
                        })
                      }
                      className={`relative mt-0.5 inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full transition-colors ${
                        options.keepOriginalIfLarger
                          ? 'bg-emerald-600 dark:bg-emerald-500'
                          : 'bg-slate-200 dark:bg-slate-700'
                      }`}
                    >
                      <span
                        className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow-xs transition-transform ${
                          options.keepOriginalIfLarger
                            ? 'translate-x-4.5'
                            : 'translate-x-1'
                        }`}
                      />
                    </button>
                  </div>

                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="text-xs font-medium text-slate-700 dark:text-slate-200">
                        导出追加 .minit 后缀
                      </div>
                      <div className="text-[11px] text-slate-400">
                        避免保存时覆盖原始文件
                      </div>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={appendSuffix}
                      onClick={() => setAppendSuffix(!appendSuffix)}
                      className={`relative mt-0.5 inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full transition-colors ${
                        appendSuffix
                          ? 'bg-emerald-600 dark:bg-emerald-500'
                          : 'bg-slate-200 dark:bg-slate-700'
                      }`}
                    >
                      <span
                        className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow-xs transition-transform ${
                          appendSuffix ? 'translate-x-4.5' : 'translate-x-1'
                        }`}
                      />
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* 仅当批量图片超过自动重压阈值且有待应用变更时，展示显式应用按钮 */}
          {optionsDirty && (
            <button
              type="button"
              onClick={() => throttledApplyAll()}
              className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-emerald-600 py-2.5 text-xs font-semibold text-white shadow-sm shadow-emerald-600/20 transition hover:bg-emerald-700 dark:bg-emerald-500 dark:text-slate-950 dark:hover:bg-emerald-400"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              应用新参数并重新压缩 ({taskCount})
            </button>
          )}
        </div>
      </div>
    </aside>
  )
}
