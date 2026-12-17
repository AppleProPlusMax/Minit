export type ImageFormat = 'jpeg' | 'png' | 'webp' | 'avif' | 'svg'

export type OutputFormatOption = 'original' | 'jpeg' | 'png' | 'webp' | 'avif'

export type PresetKey = 'light' | 'balanced' | 'extreme' | 'custom'

export type ExecutionMode = 'local' | 'cloud'

export type TaskStatus = 'queued' | 'processing' | 'done' | 'error' | 'cancelled'

export interface CompressionOptions {
  preset: PresetKey
  outputFormat: OutputFormatOption
  /** 10 - 100 */
  quality: number
  /** null 表示不限制 */
  maxWidth: number | null
  /** null 表示不限制 */
  maxHeight: number | null
  /** 是否移除 EXIF 元数据（默认移除以保护隐私并缩减体积） */
  stripMetadata: boolean
  /** 当压缩后反而变大（且未改格式/尺寸）时自动保留原图 */
  keepOriginalIfLarger: boolean
}

export interface CompressionResult {
  blob: Blob
  /** 列表专用轻量缩略图（<=128px，显著降低批量 4K 图片时的显存占用） */
  thumbnailBlob?: Blob
  outputFormat: ImageFormat
  mimeType: string
  outputExtension: string
  originalSize: number
  compressedSize: number
  originalWidth: number
  originalHeight: number
  width: number
  height: number
  keptOriginal: boolean
  /** 若清除了 SVG 内的危险脚本或外部跟踪引用则为 true */
  sanitized?: boolean
  durationMs: number
  executionMode: ExecutionMode
}

export interface ImageTask {
  id: string
  file: File
  name: string
  sourceFormat: ImageFormat
  originalSize: number
  originalUrl: string
  /** 列表渲染专用轻量缩略图 URL */
  thumbnailUrl?: string
  status: TaskStatus
  progress: number
  stage?: string
  executionMode: ExecutionMode
  /** Phase 2 预留：后端异步队列任务 ID */
  remoteJobId?: string
  /** 本次任务使用的参数快照 */
  appliedOptions: CompressionOptions
  result?: CompressionResult
  compressedUrl?: string
  error?: string
  createdAt: number
}

export interface ProgressCallback {
  (progress: number, stage?: string): void
}

/**
 * 统一压缩引擎接口
 * Phase 1 实现 LocalWorkerEngine（浏览器本地 WASM）
 * Phase 2 扩展 RemoteQueueEngine（服务端异步队列）
 */
export interface CompressionEngine {
  readonly mode: ExecutionMode
  canHandle(file: File, options: CompressionOptions): boolean
  compress(
    taskId: string,
    file: File,
    options: CompressionOptions,
    onProgress: ProgressCallback,
    signal?: AbortSignal
  ): Promise<CompressionResult>
}

export const PRESET_CONFIGS: Record<
  Exclude<PresetKey, 'custom'>,
  { label: string; desc: string; quality: number }
> = {
  light: {
    label: '轻度保真',
    desc: '几乎肉眼无损，适合高清展示图',
    quality: 88,
  },
  balanced: {
    label: '均衡推荐',
    desc: '画质与体积最佳平衡，日常首选',
    quality: 76,
  },
  extreme: {
    label: '极限瘦身',
    desc: '最大程度压低体积，适合网页配图',
    quality: 55,
  },
}

export const DEFAULT_COMPRESSION_OPTIONS: CompressionOptions = {
  preset: 'balanced',
  outputFormat: 'original',
  quality: PRESET_CONFIGS.balanced.quality,
  maxWidth: null,
  maxHeight: null,
  stripMetadata: true,
  keepOriginalIfLarger: true,
}

export const FORMAT_META: Record<
  ImageFormat,
  { label: string; mime: string; ext: string }
> = {
  jpeg: { label: 'JPG', mime: 'image/jpeg', ext: 'jpg' },
  png: { label: 'PNG', mime: 'image/png', ext: 'png' },
  webp: { label: 'WebP', mime: 'image/webp', ext: 'webp' },
  avif: { label: 'AVIF', mime: 'image/avif', ext: 'avif' },
  svg: { label: 'SVG', mime: 'image/svg+xml', ext: 'svg' },
}
