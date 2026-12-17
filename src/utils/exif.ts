/**
 * 轻量 JPEG EXIF (APP1) 段提取与回写工具
 * - 正确跳过 JPEG 规范允许的连续 0xFF 填充字节
 * - 因为像素重编码前已通过 createImageBitmap 自动应用旋转，提取 EXIF 时将
 *   IFD0 的 Orientation (0x0112) 重置为 1（正向），防止手机竖拍照片被二次旋转。
 */

function resetExifOrientation(app1Segment: Uint8Array): Uint8Array {
  // APP1 结构: [0xFF, 0xE1, lenHi, lenLo, 'E','x','i','f',0,0, TIFF_HEADER...]
  const tiffStart = 10
  if (app1Segment.length < tiffStart + 8) return app1Segment

  const view = new DataView(
    app1Segment.buffer,
    app1Segment.byteOffset,
    app1Segment.byteLength
  )

  const byteOrder = view.getUint16(tiffStart, false)
  let littleEndian: boolean
  if (byteOrder === 0x4949) {
    littleEndian = true // "II" Intel
  } else if (byteOrder === 0x4d4d) {
    littleEndian = false // "MM" Motorola
  } else {
    return app1Segment
  }

  // TIFF magic number must be 42 (0x002A)
  if (view.getUint16(tiffStart + 2, littleEndian) !== 0x002a) {
    return app1Segment
  }

  const ifd0Offset = view.getUint32(tiffStart + 4, littleEndian)
  const ifdStart = tiffStart + ifd0Offset
  if (ifdStart + 2 > app1Segment.length) return app1Segment

  const entryCount = view.getUint16(ifdStart, littleEndian)
  for (let i = 0; i < entryCount; i++) {
    const entryOffset = ifdStart + 2 + i * 12
    if (entryOffset + 12 > app1Segment.length) break

    const tag = view.getUint16(entryOffset, littleEndian)
    if (tag === 0x0112) {
      // Orientation tag (SHORT, count=1) -> reset value to 1 (Normal)
      const type = view.getUint16(entryOffset + 2, littleEndian)
      if (type === 3) {
        view.setUint16(entryOffset + 8, 1, littleEndian)
      }
      break
    }
  }

  return app1Segment
}

export function extractJpegExifSegment(buffer: ArrayBuffer): Uint8Array | null {
  const bytes = new Uint8Array(buffer)
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) {
    return null
  }

  let offset = 2
  while (offset + 2 <= bytes.length) {
    if (bytes[offset] !== 0xff) break

    // 跳过 JPEG 规范允许的连续 0xFF 填充字节
    let markerPos = offset + 1
    while (markerPos < bytes.length && bytes[markerPos] === 0xff) {
      markerPos += 1
    }
    if (markerPos >= bytes.length) break

    const marker = bytes[markerPos]
    const lengthPos = markerPos + 1

    // Start of Scan (SOS) or End of Image (EOI) -> metadata ends
    if (marker === 0xda || marker === 0xd9) break

    // Standalone markers without length
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      offset = lengthPos
      continue
    }

    if (lengthPos + 2 > bytes.length) break
    const segLength = (bytes[lengthPos] << 8) | bytes[lengthPos + 1]
    if (segLength < 2 || lengthPos + segLength > bytes.length) break

    // APP1 marker (0xFFE1) starting with "Exif\0\0"
    if (
      marker === 0xe1 &&
      segLength >= 8 &&
      bytes[lengthPos + 2] === 0x45 && // E
      bytes[lengthPos + 3] === 0x78 && // x
      bytes[lengthPos + 4] === 0x69 && // i
      bytes[lengthPos + 5] === 0x66 && // f
      bytes[lengthPos + 6] === 0x00 &&
      bytes[lengthPos + 7] === 0x00
    ) {
      // 规范化为标准 2 字节标记头 [0xFF, 0xE1] + segment payload
      const segment = new Uint8Array(2 + segLength)
      segment[0] = 0xff
      segment[1] = 0xe1
      segment.set(bytes.subarray(lengthPos, lengthPos + segLength), 2)
      return resetExifOrientation(segment)
    }

    offset = lengthPos + segLength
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
