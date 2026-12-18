import {
  FORMAT_META,
  type CompressionOptions,
  type ImageFormat,
} from '../engines/types'
import { extractJpegExifSegment, injectJpegExifSegment } from '../utils/exif'
import {
  MAX_IMAGE_DIMENSION,
  MAX_IMAGE_PIXELS,
  MAX_LOCAL_FILE_SIZE_BYTES,
  MAX_SVG_FILE_SIZE_BYTES,
  sniffImageFormatFromBytes,
} from '../utils/security'

export interface WorkerRequest {
  runId: number
  taskId: string
  fileBuffer: ArrayBuffer
  fileName: string
  mimeType: string
  sourceFormat: ImageFormat
  options: CompressionOptions
}

export type WorkerResponse =
  | {
      type: 'progress'
      runId: number
      taskId: string
      progress: number
      stage: string
    }
  | {
      type: 'done'
      runId: number
      taskId: string
      buffer: ArrayBuffer
      thumbnailBuffer?: ArrayBuffer
      thumbnailMimeType?: string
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
      sanitized?: boolean
      durationMs: number
    }
  | {
      type: 'error'
      runId: number
      taskId: string
      error: string
    }

interface WorkerContext {
  onmessage: ((ev: MessageEvent<WorkerRequest>) => void) | null
  postMessage(message: WorkerResponse, transfer?: Transferable[]): void
}

const workerCtx = self as unknown as WorkerContext

const DANGEROUS_SVG_ELEMENTS = new Set([
  'script',
  'foreignobject',
  'iframe',
  'object',
  'embed',
  'applet',
  'base',
  'meta',
  'link',
  'handler',
])

const ANIMATION_SVG_ELEMENTS = new Set([
  'animate',
  'set',
  'animatemotion',
  'animatetransform',
  'animatecolor',
])

const URL_LOCAL_ATTRS = new Set(['href', 'src', 'action', 'formaction'])

function reportProgress(
  runId: number,
  taskId: string,
  progress: number,
  stage: string
) {
  workerCtx.postMessage({ type: 'progress', runId, taskId, progress, stage })
}

function assertSafeDimensions(width: number, height: number) {
  if (width <= 0 || height <= 0) {
    throw new Error('图片尺寸无效，无法处理')
  }
  if (width > MAX_IMAGE_DIMENSION || height > MAX_IMAGE_DIMENSION) {
    throw new Error(
      `图片单边超过 ${MAX_IMAGE_DIMENSION}px 安全上限（当前 ${width}×${height}），已拦截以防浏览器内存溢出`
    )
  }
  if (width * height > MAX_IMAGE_PIXELS) {
    const mp = ((width * height) / 1_000_000).toFixed(1)
    throw new Error(
      `图片总像素超过 5000 万像素安全上限（当前 ${mp}MP），已拦截以防解压炸弹或内存溢出`
    )
  }
}

function computeTargetDimensions(
  width: number,
  height: number,
  maxWidth: number | null,
  maxHeight: number | null
): { width: number; height: number; resized: boolean } {
  let ratio = 1
  if (maxWidth && maxWidth > 0 && width > maxWidth) {
    ratio = Math.min(ratio, maxWidth / width)
  }
  if (maxHeight && maxHeight > 0 && height > maxHeight) {
    ratio = Math.min(ratio, maxHeight / height)
  }
  if (ratio >= 1) {
    return { width, height, resized: false }
  }
  return {
    width: Math.max(1, Math.round(width * ratio)),
    height: Math.max(1, Math.round(height * ratio)),
    resized: true,
  }
}

async function generateThumbnailFromSource(
  source: CanvasImageSource,
  srcWidth: number,
  srcHeight: number
): Promise<{ buffer: ArrayBuffer; mimeType: string } | undefined> {
  const maxThumb = 128
  const scale = Math.min(1, maxThumb / Math.max(srcWidth, srcHeight))
  const tw = Math.max(1, Math.round(srcWidth * scale))
  const th = Math.max(1, Math.round(srcHeight * scale))

  const thumbCanvas = new OffscreenCanvas(tw, th)
  try {
    const ctx = thumbCanvas.getContext('2d')
    if (!ctx) return undefined
    ctx.imageSmoothingEnabled = true
    ctx.imageSmoothingQuality = 'medium'
    ctx.drawImage(source, 0, 0, tw, th)

    let blob: Blob
    try {
      blob = await thumbCanvas.convertToBlob({ type: 'image/webp', quality: 0.72 })
    } catch {
      blob = await thumbCanvas.convertToBlob({ type: 'image/jpeg', quality: 0.75 })
    }
    const buffer = await blob.arrayBuffer()
    return { buffer, mimeType: blob.type || 'image/webp' }
  } catch {
    return undefined
  } finally {
    thumbCanvas.width = 0
    thumbCanvas.height = 0
  }
}

interface PreparedBitmapResult {
  imageData: ImageData
  originalWidth: number
  originalHeight: number
  width: number
  height: number
  resized: boolean
  thumbnail?: { buffer: ArrayBuffer; mimeType: string }
}

/**
 * 单画布零冗余解码与缩放流水线：
 * 优先使用 createImageBitmap 直接在唯一目标尺寸 OffscreenCanvas 上完成硬件缩放 + 白底合成，
 * 避免全尺寸像素的多次 getImageData/putImageData 往返拷贝，显著降低大图峰值内存。
 */
async function decodeAndPrepareImage(
  buffer: ArrayBuffer,
  sourceFormat: Exclude<ImageFormat, 'svg'>,
  targetFormat: Exclude<ImageFormat, 'svg'>,
  mimeType: string,
  options: CompressionOptions
): Promise<PreparedBitmapResult> {
  const fillWhite = targetFormat === 'jpeg'

  // 快速路径：浏览器原生硬件解码（自动校正 EXIF 方向）
  try {
    const blob = new Blob([buffer], {
      type: mimeType || FORMAT_META[sourceFormat].mime,
    })
    const bitmap = await createImageBitmap(blob)
    try {
      const originalWidth = bitmap.width
      const originalHeight = bitmap.height
      assertSafeDimensions(originalWidth, originalHeight)

      const { width, height, resized } = computeTargetDimensions(
        originalWidth,
        originalHeight,
        options.maxWidth,
        options.maxHeight
      )

      // 仅分配 1 个目标尺寸画布，一步完成缩放与 JPEG 白底合成
      const canvas = new OffscreenCanvas(width, height)
      try {
        const ctx = canvas.getContext('2d')
        if (!ctx) throw new Error('无法初始化离屏画布上下文')

        if (fillWhite) {
          ctx.fillStyle = '#ffffff'
          ctx.fillRect(0, 0, width, height)
        }
        ctx.imageSmoothingEnabled = true
        ctx.imageSmoothingQuality = 'high'
        ctx.drawImage(bitmap, 0, 0, width, height)

        const imageData = ctx.getImageData(0, 0, width, height)
        const thumbnail = await generateThumbnailFromSource(canvas, width, height)

        return {
          imageData,
          originalWidth,
          originalHeight,
          width,
          height,
          resized,
          thumbnail,
        }
      } finally {
        // 主动释放 OffscreenCanvas 显存/内存
        canvas.width = 0
        canvas.height = 0
      }
    } finally {
      bitmap.close()
    }
  } catch (nativeErr) {
    // 若触发了我们的安全尺寸拦截，直接抛出，不再回退解码
    if (
      nativeErr instanceof Error &&
      nativeErr.message.includes('安全上限')
    ) {
      throw nativeErr
    }

    // 浏览器原生不支持解码时回退到 WASM 解码器
    let decoded: ImageData
    if (sourceFormat === 'avif') {
      const { decode } = await import('@jsquash/avif')
      const res = await decode(buffer)
      if (!res) throw new Error('AVIF 解码失败')
      decoded = res
    } else if (sourceFormat === 'webp') {
      const { decode } = await import('@jsquash/webp')
      decoded = await decode(buffer)
    } else if (sourceFormat === 'jpeg') {
      const { decode } = await import('@jsquash/jpeg')
      decoded = await decode(buffer)
    } else if (sourceFormat === 'png') {
      const { decode } = await import('@jsquash/png')
      decoded = await decode(buffer)
    } else {
      throw new Error('暂不支持解码该图片格式')
    }

    const originalWidth = decoded.width
    const originalHeight = decoded.height
    assertSafeDimensions(originalWidth, originalHeight)

    const { width, height, resized } = computeTargetDimensions(
      originalWidth,
      originalHeight,
      options.maxWidth,
      options.maxHeight
    )

    const srcCanvas = new OffscreenCanvas(originalWidth, originalHeight)
    const dstCanvas = new OffscreenCanvas(width, height)
    try {
      const srcCtx = srcCanvas.getContext('2d')
      const dstCtx = dstCanvas.getContext('2d')
      if (!srcCtx || !dstCtx) throw new Error('无法初始化离屏画布上下文')
      srcCtx.putImageData(decoded, 0, 0)

      let imageData = decoded
      if (resized || fillWhite) {
        if (fillWhite) {
          dstCtx.fillStyle = '#ffffff'
          dstCtx.fillRect(0, 0, width, height)
        }
        dstCtx.imageSmoothingEnabled = true
        dstCtx.imageSmoothingQuality = 'high'
        dstCtx.drawImage(srcCanvas, 0, 0, width, height)
        imageData = dstCtx.getImageData(0, 0, width, height)
      }

      const thumbnail = await generateThumbnailFromSource(
        resized || fillWhite ? dstCanvas : srcCanvas,
        width,
        height
      )

      return {
        imageData,
        originalWidth,
        originalHeight,
        width,
        height,
        resized,
        thumbnail,
      }
    } finally {
      srcCanvas.width = 0
      srcCanvas.height = 0
      dstCanvas.width = 0
      dstCanvas.height = 0
    }
  }
}

async function encodeImageData(
  imageData: ImageData,
  targetFormat: Exclude<ImageFormat, 'svg'>,
  quality: number
): Promise<ArrayBuffer> {
  const clampedQ = Math.max(10, Math.min(100, Math.round(quality)))

  if (targetFormat === 'jpeg') {
    const { encode } = await import('@jsquash/jpeg')
    return encode(imageData, {
      quality: clampedQ,
      progressive: true,
      optimize_coding: true,
    })
  }

  if (targetFormat === 'webp') {
    const { encode } = await import('@jsquash/webp')
    return encode(imageData, {
      quality: clampedQ,
      method: 4,
      lossless: clampedQ >= 100 ? 1 : 0,
    })
  }

  if (targetFormat === 'avif') {
    const { encode } = await import('@jsquash/avif')
    if (clampedQ >= 100) {
      return encode(imageData, {
        lossless: true,
        quality: 100,
        qualityAlpha: -1,
        subsample: 3,
        speed: 6,
      })
    }
    const avifQuality = Math.min(95, Math.max(18, Math.round(clampedQ * 0.86)))
    return encode(imageData, {
      quality: avifQuality,
      speed: 6,
      lossless: false,
    })
  }

  // PNG：高保真无损用 OxiPNG；有损档位结合 UPNG 色彩量化 + OxiPNG 二次无损优化
  const { optimise } = await import('@jsquash/oxipng')
  if (clampedQ >= 98) {
    return optimise(imageData, { level: 2, optimiseAlpha: true })
  }

  const { default: UPNG } = await import('upng-js')
  const rgbaCopy = imageData.data.buffer.slice(
    imageData.data.byteOffset,
    imageData.data.byteOffset + imageData.data.byteLength
  )
  const colorCount = Math.max(16, Math.min(256, Math.round((clampedQ / 97) * 256)))
  const quantizedPng = UPNG.encode(
    [rgbaCopy],
    imageData.width,
    imageData.height,
    colorCount
  )

  try {
    const optimisedQuantized = await optimise(quantizedPng, {
      level: 2,
      optimiseAlpha: true,
    })
    return optimisedQuantized.byteLength < quantizedPng.byteLength
      ? optimisedQuantized
      : quantizedPng
  } catch {
    return quantizedPng
  }
}

function isUnsafeSvgUrl(rawValue: string): boolean {
  const normalized = rawValue.replace(/[\u0000-\u0020]+/g, '').toLowerCase()
  if (!normalized) return false
  // 允许 SVG 内部锚点引用（如 #grad1）
  if (normalized.startsWith('#')) return false
  // 仅允许安全位图内联 data URI
  if (/^data:image\/(png|jpeg|jpg|webp|gif);base64,/i.test(normalized)) {
    return false
  }
  // 拦截 javascript: / vbscript: / data:text/html / 外部 http(s) 或 // 追踪资源
  return true
}

function isUnsafeCssText(cssText: string): boolean {
  // 拦截 @import、javascript/vbscript、expression、绑定行为以及任何非 #id 本地锚点的 url(...)
  return /(@import\b|javascript\s*:|vbscript\s*:|expression\s*\(|-moz-binding\s*:|behavior\s*:|url\s*\(\s*['"]?\s*(?!#))/i.test(
    cssText
  )
}

function getLocalName(name: string): string {
  const colonIdx = name.lastIndexOf(':')
  return (colonIdx >= 0 ? name.slice(colonIdx + 1) : name).toLowerCase()
}

async function processSvg(
  req: WorkerRequest,
  startTime: number
): Promise<void> {
  const { runId, taskId, fileBuffer, options } = req

  if (fileBuffer.byteLength > MAX_SVG_FILE_SIZE_BYTES) {
    throw new Error('SVG 文件超过 5 MB 本地安全上限，请先精简后再试')
  }

  reportProgress(runId, taskId, 30, '解析并安全清洗 SVG...')

  const decoder = new TextDecoder('utf-8')
  const rawSvg = decoder.decode(fileBuffer)
  if (!rawSvg.trim() || !/<svg[\s>]/i.test(rawSvg)) {
    throw new Error('无效的 SVG 文件，未找到有效的 <svg> 根节点')
  }

  let width = 0
  let height = 0
  const vbMatch = rawSvg.match(/viewBox=["']\s*[\d.-]+\s+[\d.-]+\s+([\d.]+)\s+([\d.]+)\s*["']/i)
  if (vbMatch) {
    width = Math.round(parseFloat(vbMatch[1]) || 0)
    height = Math.round(parseFloat(vbMatch[2]) || 0)
  } else {
    const wMatch = rawSvg.match(/\bwidth=["']([\d.]+)/i)
    const hMatch = rawSvg.match(/\bheight=["']([\d.]+)/i)
    width = Math.round(parseFloat(wMatch?.[1] ?? '0') || 0)
    height = Math.round(parseFloat(hMatch?.[1] ?? '0') || 0)
  }

  reportProgress(runId, taskId, 60, 'SVGO 精简矢量路径与脚本清理...')
  const { optimize } = await import('svgo/browser')
  const floatPrecision = options.quality >= 85 ? 3 : options.quality >= 65 ? 2 : 1

  let sanitizedDangerous = false

  let optimizedData: string
  try {
    const result = optimize(rawSvg, {
      multipass: true,
      floatPrecision,
      plugins: [
        // 必须放在 preset-default 与 removeScripts 之前，确保准确记录 sanitizedDangerous，
        // 绝不因 removeScripts 先删节点导致误判“未清洗”而回退带毒原文件！
        {
          name: 'minitSanitizeSvg',
          fn: () => ({
            element: {
              enter(node, parentNode) {
                const tagLower = getLocalName(node.name)
                if (DANGEROUS_SVG_ELEMENTS.has(tagLower)) {
                  sanitizedDangerous = true
                  parentNode.children = parentNode.children.filter(
                    (child) => child !== node
                  )
                  return
                }

                // 拦截 <style> 中的 @import、javascript:、expression() 与外部追踪 URL
                if (tagLower === 'style') {
                  const cssText = node.children
                    .map((child) =>
                      child.type === 'text' || child.type === 'cdata'
                        ? child.value
                        : ''
                    )
                    .join('')
                  if (isUnsafeCssText(cssText)) {
                    sanitizedDangerous = true
                    parentNode.children = parentNode.children.filter(
                      (child) => child !== node
                    )
                    return
                  }
                }

                // 拦截 <animate> / <set> 等动画节点向 href / on* 注入脚本或外链
                if (ANIMATION_SVG_ELEMENTS.has(tagLower)) {
                  const targetAttr = getLocalName(node.attributes.attributeName || '')
                  const animValues = [
                    node.attributes.to,
                    node.attributes.from,
                    node.attributes.values,
                  ]
                    .filter(Boolean)
                    .join(' ')
                  if (
                    targetAttr.startsWith('on') ||
                    URL_LOCAL_ATTRS.has(targetAttr) ||
                    /(javascript:|vbscript:|data:text\/html|https?:|\/\/)/i.test(animValues)
                  ) {
                    sanitizedDangerous = true
                    parentNode.children = parentNode.children.filter(
                      (child) => child !== node
                    )
                    return
                  }
                }

                for (const [attrName, attrValue] of Object.entries(node.attributes)) {
                  const attrLocal = getLocalName(attrName)
                  // 剥离所有 on* 事件处理器（含命名空间变体）
                  if (attrLocal.startsWith('on')) {
                    sanitizedDangerous = true
                    delete node.attributes[attrName]
                    continue
                  }
                  // 清洗任何命名空间下的 href / xlink:href / ns0:href / src / action
                  if (URL_LOCAL_ATTRS.has(attrLocal) && isUnsafeSvgUrl(attrValue)) {
                    sanitizedDangerous = true
                    delete node.attributes[attrName]
                    continue
                  }
                  // 拦截行内 style 中的危险 CSS 规则
                  if (attrLocal === 'style' && isUnsafeCssText(attrValue)) {
                    sanitizedDangerous = true
                    delete node.attributes[attrName]
                  }
                }
              },
            },
          }),
        },
        'preset-default',
        'removeScripts',
      ],
    })
    optimizedData = result.data
  } catch {
    throw new Error('SVG 语法解析失败，请检查文件是否损坏')
  }

  const encoder = new TextEncoder()
  const optimizedBytes = encoder.encode(optimizedData)
  let finalBuffer: ArrayBuffer = optimizedBytes.buffer.slice(
    optimizedBytes.byteOffset,
    optimizedBytes.byteOffset + optimizedBytes.byteLength
  )

  let keptOriginal = false
  // 如果原 SVG 含危险脚本/外链已被清洗，绝不回退返回带毒原文件
  if (
    !sanitizedDangerous &&
    options.keepOriginalIfLarger &&
    finalBuffer.byteLength >= fileBuffer.byteLength
  ) {
    finalBuffer = fileBuffer
    keptOriginal = true
  }

  reportProgress(runId, taskId, 100, '完成')
  const meta = FORMAT_META.svg

  workerCtx.postMessage(
    {
      type: 'done',
      runId,
      taskId,
      buffer: finalBuffer,
      outputFormat: 'svg',
      mimeType: meta.mime,
      outputExtension: meta.ext,
      originalSize: fileBuffer.byteLength,
      compressedSize: finalBuffer.byteLength,
      originalWidth: width,
      originalHeight: height,
      width,
      height,
      keptOriginal,
      sanitized: sanitizedDangerous,
      durationMs: Math.round(performance.now() - startTime),
    },
    [finalBuffer]
  )
}

async function handleTask(req: WorkerRequest) {
  const startTime = performance.now()
  const { runId, taskId, fileBuffer, mimeType, options } = req

  try {
    if (fileBuffer.byteLength === 0) {
      throw new Error('文件为空（0 B），无法压缩')
    }
    if (fileBuffer.byteLength > MAX_LOCAL_FILE_SIZE_BYTES) {
      throw new Error('单文件超过 50 MB 本地处理上限，请拆分或等待 Phase 2 云端队列')
    }

    // 通过二进制文件头魔数校验真实格式，拦截伪造扩展名的非法文件
    const realFormat = sniffImageFormatFromBytes(fileBuffer)
    if (!realFormat) {
      if (req.sourceFormat === 'svg') {
        throw new Error('无效的 SVG 文件，未找到有效的 <svg> 根节点')
      }
      throw new Error('文件内容与图片格式不匹配或已损坏，无法压缩')
    }

    if (realFormat === 'svg') {
      await processSvg({ ...req, sourceFormat: 'svg' }, startTime)
      return
    }

    const targetFormat: Exclude<ImageFormat, 'svg'> =
      options.outputFormat === 'original' ? realFormat : options.outputFormat

    reportProgress(runId, taskId, 20, '解码与单画布预处理...')
    const prepared = await decodeAndPrepareImage(
      fileBuffer,
      realFormat,
      targetFormat,
      mimeType,
      options
    )

    reportProgress(runId, taskId, 55, `WASM ${FORMAT_META[targetFormat].label} 编码中...`)
    let encodedBuffer = await encodeImageData(
      prepared.imageData,
      targetFormat,
      options.quality
    )

    // 如果用户明确关闭了“移除 EXIF”且为 JPG -> JPG，则回填已校正方向的原始 EXIF 段
    if (!options.stripMetadata && realFormat === 'jpeg' && targetFormat === 'jpeg') {
      const exifSegment = extractJpegExifSegment(fileBuffer)
      if (exifSegment) {
        encodedBuffer = injectJpegExifSegment(encodedBuffer, exifSegment)
      }
    }

    reportProgress(runId, taskId, 92, '校验压缩结果...')
    const formatChanged = targetFormat !== realFormat
    let keptOriginal = false
    let finalBuffer = encodedBuffer

    if (
      options.keepOriginalIfLarger &&
      !formatChanged &&
      !prepared.resized &&
      encodedBuffer.byteLength >= fileBuffer.byteLength
    ) {
      finalBuffer = fileBuffer
      keptOriginal = true
    }

    const meta = FORMAT_META[targetFormat]
    const transferList: Transferable[] = [finalBuffer]
    if (prepared.thumbnail) {
      transferList.push(prepared.thumbnail.buffer)
    }

    reportProgress(runId, taskId, 100, '完成')

    workerCtx.postMessage(
      {
        type: 'done',
        runId,
        taskId,
        buffer: finalBuffer,
        thumbnailBuffer: prepared.thumbnail?.buffer,
        thumbnailMimeType: prepared.thumbnail?.mimeType,
        outputFormat: targetFormat,
        mimeType: meta.mime,
        outputExtension: meta.ext,
        originalSize: fileBuffer.byteLength,
        compressedSize: finalBuffer.byteLength,
        originalWidth: prepared.originalWidth,
        originalHeight: prepared.originalHeight,
        width: prepared.width,
        height: prepared.height,
        keptOriginal,
        durationMs: Math.round(performance.now() - startTime),
      },
      transferList
    )
  } catch (err) {
    const message =
      err instanceof Error ? err.message : '图片压缩过程中发生未知错误'
    workerCtx.postMessage({
      type: 'error',
      runId,
      taskId,
      error: message,
    })
  }
}

workerCtx.onmessage = (event: MessageEvent<WorkerRequest>) => {
  void handleTask(event.data)
}
