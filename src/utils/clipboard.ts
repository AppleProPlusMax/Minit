import type { ImageTask } from '../engines/types'

async function toPngBlob(blob: Blob, mimeType: string): Promise<Blob> {
  if (mimeType === 'image/png') {
    return blob
  }
  const bitmap = await createImageBitmap(blob)
  const canvas = document.createElement('canvas')
  try {
    canvas.width = bitmap.width
    canvas.height = bitmap.height
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('无法创建画布转换图片')
    ctx.drawImage(bitmap, 0, 0)
    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error('生成剪贴板图片失败'))),
        'image/png'
      )
    })
  } finally {
    bitmap.close()
    canvas.width = 0
    canvas.height = 0
  }
}

/**
 * 将压缩后的图片复制到系统剪贴板，便于直接 Ctrl+V 粘贴到微信/飞书/文档。
 * - SVG 复制精简清洗后的 SVG 文本代码
 * - 位图将 Promise<Blob> 直接传入 ClipboardItem，保证在点击手势同步栈内发起 write()，
 *   避免 Safari 及严格用户激活策略下因提前 await 转码触发 NotAllowedError 失败。
 */
export async function copyTaskResultToClipboard(
  task: ImageTask
): Promise<'image' | 'svg'> {
  const result = task.result
  if (!result) {
    throw new Error('图片尚未压缩完成')
  }

  if (result.outputFormat === 'svg') {
    const svgText = await result.blob.text()
    await navigator.clipboard.writeText(svgText)
    return 'svg'
  }

  if (!navigator.clipboard || typeof ClipboardItem === 'undefined') {
    throw new Error('当前浏览器环境不支持复制图片到剪贴板，请直接下载')
  }

  const pngBlobPromise = toPngBlob(result.blob, result.mimeType)
  await navigator.clipboard.write([
    new ClipboardItem({
      'image/png': pngBlobPromise,
    }),
  ])
  return 'image'
}
