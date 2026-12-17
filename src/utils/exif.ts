/**
 * 轻量 JPEG EXIF (APP1) 段提取与回写工具
 * 用于当用户关闭“移除 EXIF”时，在 JPG -> JPG 本地重编码后无损保留原始拍摄信息。
 */

export function extractJpegExifSegment(buffer: ArrayBuffer): Uint8Array | null {
  const bytes = new Uint8Array(buffer)
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) {
    return null
  }

  let offset = 2
  while (offset + 4 <= bytes.length) {
    if (bytes[offset] !== 0xff) break
    const marker = bytes[offset + 1]

    // Start of Scan (SOS) or End of Image (EOI) -> metadata ends
    if (marker === 0xda || marker === 0xd9) break

    // Standalone markers without length
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      offset += 2
      continue
    }

    const segLength = (bytes[offset + 2] << 8) | bytes[offset + 3]
    if (segLength < 2 || offset + 2 + segLength > bytes.length) break

    // APP1 marker (0xFFE1) starting with "Exif\0\0"
    if (
      marker === 0xe1 &&
      segLength >= 8 &&
      bytes[offset + 4] === 0x45 && // E
      bytes[offset + 5] === 0x78 && // x
      bytes[offset + 6] === 0x69 && // i
      bytes[offset + 7] === 0x66 && // f
      bytes[offset + 8] === 0x00 &&
      bytes[offset + 9] === 0x00
    ) {
      return bytes.slice(offset, offset + 2 + segLength)
    }

    offset += 2 + segLength
  }

  return null
}

export function injectJpegExifSegment(
  jpegBuffer: ArrayBuffer,
  exifSegment: Uint8Array
): ArrayBuffer {
  const bytes = new Uint8Array(jpegBuffer)
  if (bytes.length < 2 || bytes[0] !== 0xff || bytes[1] !== 0xd8) {
    return jpegBuffer
  }

  const merged = new Uint8Array(bytes.length + exifSegment.length)
  // SOI (0xFF 0xD8)
  merged[0] = bytes[0]
  merged[1] = bytes[1]
  // Insert APP1 Exif segment right after SOI
  merged.set(exifSegment, 2)
  // Append rest of encoded JPEG
  merged.set(bytes.subarray(2), 2 + exifSegment.length)
  return merged.buffer
}
