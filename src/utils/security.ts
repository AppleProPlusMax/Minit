import type { ImageFormat } from '../engines/types'

/** 本地单文件大小上限（50 MB；SVG 为 5 MB），超出建议走 Phase 2 云端队列 */
export const MAX_LOCAL_FILE_SIZE_BYTES = 50 * 1024 * 1024
export const MAX_SVG_FILE_SIZE_BYTES = 5 * 1024 * 1024

/** 解压炸弹防护：最大总像素 5000 万像素（约 200MB RGBA 峰值），最大单边 16384px */
export const MAX_IMAGE_PIXELS = 50_000_000
export const MAX_IMAGE_DIMENSION = 16384

/** 文件夹拖拽防护：最大递归深度与单次最大扫描文件数 */
export const MAX_DIRECTORY_DEPTH = 12
export const MAX_BATCH_SCAN_FILES = 500

function readFourCC(bytes: Uint8Array, offset: number): string {
  return String.fromCharCode(
    bytes[offset],
    bytes[offset + 1],
    bytes[offset + 2],
    bytes[offset + 3]
  )
}

/**
 * 精准校验 ISOBMFF ftyp 盒中是否明确声明了 avif / avis brand，
 * 防止把通用 HEIF 容器 (mif1/heic) 误判为 AVIF 导致解码崩溃。
 */
function isAvifFtyp(bytes: Uint8Array): boolean {
  if (bytes.length < 12) return false
  if (readFourCC(bytes, 4) !== 'ftyp') return false

  const boxSize =
    ((bytes[0] << 24) | (bytes[1] << 16) | (bytes[2] << 8) | bytes[3]) >>> 0
  const majorBrand = readFourCC(bytes, 8)
  if (majorBrand === 'avif' || majorBrand === 'avis') {
    return true
  }

  // 遍历 ftyp 盒内的 compatible brands（从偏移 16 开始每 4 字节一个 brand）
  const limit = Math.min(bytes.length, boxSize >= 16 ? boxSize : 64, 512)
  for (let pos = 16; pos + 4 <= limit; pos += 4) {
    const compat = readFourCC(bytes, pos)
    if (compat === 'avif' || compat === 'avis') {
      return true
    }
  }
  return false
}

/**
 * 通过文件头魔数（Magic Bytes）识别真实图片格式，防止伪造扩展名绕过校验。
 * 返回 null 表示并非支持的合法图片二进制头。
 */
export function sniffImageFormatFromBytes(buffer: ArrayBuffer): ImageFormat | null {
  const bytes = new Uint8Array(buffer)
  if (bytes.length < 4) return null

  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'jpeg'
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return 'png'
  }

  // WebP: RIFF....WEBP
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 && // R
    bytes[1] === 0x49 && // I
    bytes[2] === 0x46 && // F
    bytes[3] === 0x46 && // F
    bytes[8] === 0x57 && // W
    bytes[9] === 0x45 && // E
    bytes[10] === 0x42 && // B
    bytes[11] === 0x50 // P
  ) {
    return 'webp'
  }

  // AVIF: 严格匹配 ftyp 内的 avif/avis brand（排除 HEIC/HEIF）
  if (isAvifFtyp(bytes)) {
    return 'avif'
  }

  // SVG: 支持 UTF-8 BOM 以及带有较长注释头/DOCTYPE 的 Illustrator/Figma 导出文件（探测前 16KB）
  const probeLen = Math.min(bytes.length, 16 * 1024)
  for (let i = 0; i < probeLen; i++) {
    if (bytes[i] === 0x00) return null
  }
  const startOffset =
    bytes.length >= 3 &&
    bytes[0] === 0xef &&
    bytes[1] === 0xbb &&
    bytes[2] === 0xbf
      ? 3
      : 0
  const headText = new TextDecoder('utf-8', { fatal: false }).decode(
    bytes.subarray(startOffset, probeLen)
  )
  if (/<svg[\s>]/i.test(headText)) {
    return 'svg'
  }

  return null
}

/**
 * 清洗文件名，消除 ZIP Slip 路径穿越（../、/、\）、控制字符与非法系统字符
 */
export function sanitizeFilenameBase(rawName: string): string {
  // 去掉任何目录前缀，仅保留末段文件名
  const lastSegment = rawName.split(/[/\\]/).pop() ?? ''
  // 去除控制字符、Windows 非法字符和连续点号
  let cleaned = lastSegment
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/[<>:"|?*]/g, '_')
    .replace(/\.{2,}/g, '.')
    .replace(/^[\s.]+|[\s.]+$/g, '')

  // 防止 Windows 设备保留名（CON / PRN / AUX / NUL / COM1-9 / LPT1-9）
  if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(cleaned)) {
    cleaned = `_${cleaned}`
  }

  if (!cleaned) {
    return 'image'
  }

  // 限制过长文件名避免文件系统报错
  return cleaned.slice(0, 120)
}
