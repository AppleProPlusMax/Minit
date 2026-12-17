import { FORMAT_META, type ImageFormat } from '../engines/types'
import { sanitizeFilenameBase } from './security'

export function formatBytes(bytes: number, decimals = 1): string {
  if (bytes <= 0) return '0 B'
  const k = 1024
  const sizes = ['B', 'KB', 'MB', 'GB']
  const i = Math.min(Math.floor(Math.log(bytes) / Math.log(k)), sizes.length - 1)
  const val = bytes / Math.pow(k, i)
  return `${i === 0 ? Math.round(val) : val.toFixed(decimals)} ${sizes[i]}`
}

export function calcSavingsPercent(original: number, compressed: number): number {
  if (original <= 0) return 0
  return Math.round(((original - compressed) / original) * 100)
}

export function detectImageFormat(file: File): ImageFormat | null {
  const type = file.type.toLowerCase()
  const name = file.name.toLowerCase()

  if (type === 'image/jpeg' || type === 'image/jpg' || /\.jpe?g$/.test(name)) {
    return 'jpeg'
  }
  if (type === 'image/png' || /\.png$/.test(name)) {
    return 'png'
  }
  if (type === 'image/webp' || /\.webp$/.test(name)) {
    return 'webp'
  }
  if (type === 'image/avif' || /\.avif$/.test(name)) {
    return 'avif'
  }
  if (type === 'image/svg+xml' || /\.svg$/.test(name)) {
    return 'svg'
  }
  return null
}

export function buildOutputFilename(
  originalName: string,
  outputFormat: ImageFormat,
  addSuffix = false
): string {
  const safeName = sanitizeFilenameBase(originalName)
  const dotIdx = safeName.lastIndexOf('.')
  const baseName = dotIdx > 0 ? safeName.slice(0, dotIdx) : safeName
  const ext = FORMAT_META[outputFormat].ext
  return addSuffix ? `${baseName}.minit.${ext}` : `${baseName}.${ext}`
}

export function formatDuration(ms: number): string {
  if (ms < 1000) return `${Math.round(ms)}ms`
  return `${(ms / 1000).toFixed(1)}s`
}
