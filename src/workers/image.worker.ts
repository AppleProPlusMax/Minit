import {
  FORMAT_META,
  type CompressionOptions,
  type ImageFormat,
} from '../engines/types'
import { extractJpegExifSegment, injectJpegExifSegment } from '../utils/exif'

export interface WorkerRequest {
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
      taskId: string
      progress: number
      stage: string
    }
  | {
      type: 'done'
      taskId: string
      buffer: ArrayBuffer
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
      durationMs: number
    }
  | {
      type: 'error'
      taskId: string
      error: string
    }

interface WorkerContext {
  onmessage: ((ev: MessageEvent<WorkerRequest>) => void) | null
  postMessage(message: WorkerResponse, transfer?: Transferable[]): void
}

const workerCtx = self as unknown as WorkerContext

function reportProgress(taskId: string, progress: number, stage: string) {
  workerCtx.postMessage({ type: 'progress', taskId, progress, stage })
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

async function decodeToImageData(
  buffer: ArrayBuffer,
  sourceFormat: ImageFormat,
  mimeType: string
): Promise<{ imageData: ImageData; width: number; height: number }> {
  // 优先使用原生 createImageBitmap（硬件加速且自动校正 EXIF 方向）
  try {
    const blob = new Blob([buffer], { type: mimeType || FORMAT_META[sourceFormat].mime })
    const bitmap = await createImageBitmap(blob)
    try {
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
      const ctx = canvas.getContext('2d')
      if (!ctx) throw new Error('无法初始化离屏画布上下文')
      ctx.drawImage(bitmap, 0, 0)
      const imageData = ctx.getImageData(0, 0, bitmap.width, bitmap.height)
      return { imageData, width: bitmap.width, height: bitmap.height }
    } finally {
      bitmap.close()
    }
  } catch {
    // 浏览器原生不支持解码时回退到 WASM 解码器
    if (sourceFormat === 'avif') {
      const { decode } = await import('@jsquash/avif')
      const imageData = await decode(buffer)
      if (!imageData) throw new Error('AVIF 解码失败')
      return { imageData, width: imageData.width, height: imageData.height }
    }
    if (sourceFormat === 'webp') {
      const { decode } = await import('@jsquash/webp')
      const imageData = await decode(buffer)
      return { imageData, width: imageData.width, height: imageData.height }
    }
    if (sourceFormat === 'jpeg') {
      const { decode } = await import('@jsquash/jpeg')
      const imageData = await decode(buffer)
      return { imageData, width: imageData.width, height: imageData.height }
    }
    if (sourceFormat === 'png') {
      const { decode } = await import('@jsquash/png')
      const imageData = await decode(buffer)
      return { imageData, width: imageData.width, height: imageData.height }
    }
    throw new Error('暂不支持解码该图片格式')
  }
}

function resizeAndComposite(
  source: ImageData,
  targetWidth: number,
  targetHeight: number,
  fillWhiteBackground: boolean
): ImageData {
  const needsCanvas =
    targetWidth !== source.width ||
    targetHeight !== source.height ||
    fillWhiteBackground

  if (!needsCanvas) {
    return source
  }

  const srcCanvas = new OffscreenCanvas(source.width, source.height)
  const srcCtx = srcCanvas.getContext('2d')
  if (!srcCtx) throw new Error('无法初始化源画布')
  srcCtx.putImageData(source, 0, 0)

  const dstCanvas = new OffscreenCanvas(targetWidth, targetHeight)
  const dstCtx = dstCanvas.getContext('2d')
  if (!dstCtx) throw new Error('无法初始化目标画布')

  if (fillWhiteBackground) {
    dstCtx.fillStyle = '#ffffff'
    dstCtx.fillRect(0, 0, targetWidth, targetHeight)
  }

  dstCtx.imageSmoothingEnabled = true
  dstCtx.imageSmoothingQuality = 'high'
  dstCtx.drawImage(srcCanvas, 0, 0, targetWidth, targetHeight)
  return dstCtx.getImageData(0, 0, targetWidth, targetHeight)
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
      // 无损 AVIF 需显式对齐内部参数以避免编码器告警
      return encode(imageData, {
        lossless: true,
        quality: 100,
        qualityAlpha: -1,
        subsample: 3,
        speed: 6,
      })
    }
    // AVIF 在 50-85 区间已有极高画质，speed: 6 兼顾编码速度与体积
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
  // 将 10-97 的质量映射为 16-256 调色板颜色数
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

async function processSvg(
  req: WorkerRequest,
  startTime: number
): Promise<void> {
  const { taskId, fileBuffer, options } = req
  reportProgress(taskId, 30, '解析 SVG 矢量节点...')

  const decoder = new TextDecoder('utf-8')
  const rawSvg = decoder.decode(fileBuffer)
  if (!rawSvg.trim() || !/<svg[\s>]/i.test(rawSvg)) {
    throw new Error('无效的 SVG 文件，未找到有效的 <svg> 根节点')
  }

  // 提取基础宽高信息用于展示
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

  // SVG 始终保持矢量格式以 SVGO 精简（即便全局选择了位图输出格式也不报错）
  reportProgress(taskId, 60, 'SVGO 精简矢量路径...')
  const { optimize } = await import('svgo/browser')
  const floatPrecision = options.quality >= 85 ? 3 : options.quality >= 65 ? 2 : 1

  let optimizedData: string
  try {
    const result = optimize(rawSvg, {
      multipass: true,
      floatPrecision,
      plugins: ['preset-default'],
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
  if (
    options.keepOriginalIfLarger &&
    finalBuffer.byteLength >= fileBuffer.byteLength
  ) {
    finalBuffer = fileBuffer
    keptOriginal = true
  }

  reportProgress(taskId, 100, '完成')
  const meta = FORMAT_META.svg

  workerCtx.postMessage(
    {
      type: 'done',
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
      durationMs: Math.round(performance.now() - startTime),
    },
    [finalBuffer]
  )
}

async function handleTask(req: WorkerRequest) {
  const startTime = performance.now()
  const { taskId, fileBuffer, sourceFormat, mimeType, options } = req

  try {
    if (fileBuffer.byteLength === 0) {
      throw new Error('文件为空（0 B），无法压缩')
    }

    if (sourceFormat === 'svg') {
      await processSvg(req, startTime)
      return
    }

    reportProgress(taskId, 15, '解码图片像素...')
    const { imageData: decoded, width: originalWidth, height: originalHeight } =
      await decodeToImageData(fileBuffer, sourceFormat, mimeType)

    const targetFormat: Exclude<ImageFormat, 'svg'> =
      options.outputFormat === 'original' ? sourceFormat : options.outputFormat

    const { width, height, resized } = computeTargetDimensions(
      originalWidth,
      originalHeight,
      options.maxWidth,
      options.maxHeight
    )

    reportProgress(taskId, 35, resized ? '调整尺寸与像素预处理...' : '准备压缩编码...')
    const preparedImageData = resizeAndComposite(
      decoded,
      width,
      height,
      targetFormat === 'jpeg'
    )

    reportProgress(taskId, 55, `WASM ${FORMAT_META[targetFormat].label} 编码中...`)
    let encodedBuffer = await encodeImageData(
      preparedImageData,
      targetFormat,
      options.quality
    )

    // 如果用户明确关闭了“移除 EXIF”且为 JPG -> JPG，则回填原始 APP1 EXIF 段
    if (!options.stripMetadata && sourceFormat === 'jpeg' && targetFormat === 'jpeg') {
      const exifSegment = extractJpegExifSegment(fileBuffer)
      if (exifSegment) {
        encodedBuffer = injectJpegExifSegment(encodedBuffer, exifSegment)
      }
    }

    reportProgress(taskId, 92, '校验压缩结果...')
    const formatChanged = targetFormat !== sourceFormat
    let keptOriginal = false
    let finalBuffer = encodedBuffer

    if (
      options.keepOriginalIfLarger &&
      !formatChanged &&
      !resized &&
      encodedBuffer.byteLength >= fileBuffer.byteLength
    ) {
      finalBuffer = fileBuffer
      keptOriginal = true
    }

    const meta = FORMAT_META[targetFormat]
    reportProgress(taskId, 100, '完成')

    workerCtx.postMessage(
      {
        type: 'done',
        taskId,
        buffer: finalBuffer,
        outputFormat: targetFormat,
        mimeType: meta.mime,
        outputExtension: meta.ext,
        originalSize: fileBuffer.byteLength,
        compressedSize: finalBuffer.byteLength,
        originalWidth,
        originalHeight,
        width,
        height,
        keptOriginal,
        durationMs: Math.round(performance.now() - startTime),
      },
      [finalBuffer]
    )
  } catch (err) {
    const message =
      err instanceof Error ? err.message : '图片压缩过程中发生未知错误'
    workerCtx.postMessage({
      type: 'error',
      taskId,
      error: message,
    })
  }
}

workerCtx.onmessage = (event: MessageEvent<WorkerRequest>) => {
  void handleTask(event.data)
}
