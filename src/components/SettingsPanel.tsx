import { RefreshCw, SlidersHorizontal } from 'lucide-react'
import {
  PRESET_CONFIGS,
  type OutputFormatOption,
  type PresetKey,
} from '../engines/types'
import { useTaskStore } from '../store/useTaskStore'

const FORMAT_OPTIONS: Array<{ value: OutputFormatOption; label: string; hint?: string }> = [
  { value: 'original', label: '原格式' },
  { value: 'webp', label: 'WebP', hint: '推荐' },
  { value: 'avif', label: 'AVIF', hint: '极限' },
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
  const options = useTaskStore((s) => s.options)
  const optionsDirty = useTaskStore((s) => s.optionsDirty)
  const appendSuffix = useTaskStore((s) => s.appendFilenameSuffix)
  const updateOptions = useTaskStore((s) => s.updateOptions)
  const applyPreset = useTaskStore((s) => s.applyPreset)
  const setAppendSuffix = useTaskStore((s) => s.setAppendFilenameSuffix)
  const recompressAll = useTaskStore((s) => s.recompressAll)

  const handleNumberInput = (
    field: 'maxWidth' | 'maxHeight',
    raw: string
  ) => {
    const trimmed = raw.trim()
    if (!trimmed) {
      updateOptions({ [field]: null })
      return
    }
    const parsed = parseInt(trimmed, 10)
    if (!Number.isNaN(parsed) && parsed > 0) {
      updateOptions({ [field]: Math.min(16384, parsed) })
    }
  }

  return (
    <aside className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-2xs dark:border-slate-800/80 dark:bg-slate-900/90 lg:sticky lg:top-22">
      <div className="mb-5 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <SlidersHorizontal className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
          <h2 className="text-sm font-bold text-slate-900 dark:text-white">
            全局瘦身设置
          </h2>
        </div>
        {optionsDirty && (
          <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-700 dark:bg-amber-950/80 dark:text-amber-300">
            未应用
          </span>
        )}
      </div>

      <div className="space-y-5">
        {/* 1. 预设档位 */}
        <div>
          <label className="mb-2 block text-xs font-semibold text-slate-600 dark:text-slate-300">
            压缩强度预设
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
                  <div className="text-xs font-semibold">{cfg.label}</div>
                </button>
              )
            })}
          </div>
          <p className="mt-1.5 text-[11px] text-slate-400 dark:text-slate-500">
            {options.preset === 'custom'
              ? '自定义画质参数，可随时微调'
              : PRESET_CONFIGS[options.preset].desc}
          </p>
        </div>

        {/* 2. 质量滑块 */}
        <div>
          <div className="mb-2 flex items-center justify-between">
            <label
              htmlFor="quality-slider"
              className="text-xs font-semibold text-slate-600 dark:text-slate-300"
            >
              压缩画质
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
                updateOptions({ quality: parseInt(e.target.value, 10) })
              }
              className="minit-range relative z-10 w-full"
            />
          </div>
          <div className="mt-1.5 flex justify-between text-[10px] text-slate-400">
            <span>极限体积 (10)</span>
            <span>PNG 98+ 纯无损</span>
            <span>高画质 (100)</span>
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
                    <span className="rounded bg-emerald-600/10 px-1 py-0.2 text-[9px] font-bold text-emerald-700 dark:bg-emerald-400/15 dark:text-emerald-300">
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

        {/* 4. 尺寸限制 */}
        <div>
          <div className="mb-2 flex items-center justify-between">
            <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">
              尺寸上限（等比缩小）
            </label>
            <span className="text-[11px] text-slate-400">不放大原图</span>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div className="relative">
              <input
                type="number"
                min={16}
                max={16384}
                placeholder="最大宽度"
                value={options.maxWidth ?? ''}
                onChange={(e) => handleNumberInput('maxWidth', e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-slate-50/70 py-2 pl-3 pr-8 text-xs font-medium text-slate-800 placeholder:text-slate-400 focus:border-emerald-500 focus:bg-white focus:outline-none dark:border-slate-700/80 dark:bg-slate-800/60 dark:text-slate-100 dark:focus:border-emerald-500 dark:focus:bg-slate-900"
              />
              <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[10px] text-slate-400">
                px
              </span>
            </div>

            <div className="relative">
              <input
                type="number"
                min={16}
                max={16384}
                placeholder="最大高度"
                value={options.maxHeight ?? ''}
                onChange={(e) => handleNumberInput('maxHeight', e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-slate-50/70 py-2 pl-3 pr-8 text-xs font-medium text-slate-800 placeholder:text-slate-400 focus:border-emerald-500 focus:bg-white focus:outline-none dark:border-slate-700/80 dark:bg-slate-800/60 dark:text-slate-100 dark:focus:border-emerald-500 dark:focus:bg-slate-900"
              />
              <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[10px] text-slate-400">
                px
              </span>
            </div>
          </div>

          <div className="mt-2 flex flex-wrap gap-1.5">
            {QUICK_MAX_WIDTHS.map((preset) => {
              const active = options.maxWidth === preset.value && options.maxHeight === null
              return (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() =>
                    updateOptions({ maxWidth: preset.value, maxHeight: null })
                  }
                  className={`cursor-pointer rounded-lg px-2 py-1 text-[11px] font-medium transition ${
                    active
                      ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200/80 dark:bg-slate-800 dark:text-slate-400 dark:hover:bg-slate-700'
                  }`}
                >
                  {preset.value ? `宽 ≤ ${preset.label}` : preset.label}
                </button>
              )
            })}
          </div>
        </div>

        {/* 5. 开关项 */}
        <div className="space-y-3.5 border-t border-slate-100 pt-4 dark:border-slate-800">
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                移除 EXIF 隐私信息
              </div>
              <div className="text-[11px] text-slate-400">
                清除拍摄设备、GPS 定位等元数据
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
                  options.stripMetadata ? 'translate-x-4.5' : 'translate-x-1'
                }`}
              />
            </button>
          </div>

          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                防变大智能兜底
              </div>
              <div className="text-[11px] text-slate-400">
                压缩后体积未减少时自动保留原图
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
              <div className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                导出追加 .minit 后缀
              </div>
              <div className="text-[11px] text-slate-400">
                例：photo.minit.jpg，避免覆盖原文件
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

        {/* 参数脏状态时高亮应用按钮 */}
        {optionsDirty && (
          <button
            type="button"
            onClick={recompressAll}
            className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-emerald-600 py-2.5 text-xs font-semibold text-white shadow-sm shadow-emerald-600/20 transition hover:bg-emerald-700 dark:bg-emerald-500 dark:text-slate-950 dark:hover:bg-emerald-400"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            应用新参数并重新压缩全部
          </button>
        )}
      </div>
    </aside>
  )
}
