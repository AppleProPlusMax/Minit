import type { ImageTask } from '../engines/types'

/**
 * 将压缩后的图片复制到系统剪贴板，便于直接 Ctrl+V 粘贴到微信/飞书/文档。
 * - SVG 复制精简后的 SVG 文本代码
 * - 位图利用浏览器 ClipboardItem 写入（若非 PNG，先经 Canvas 转为 PNG Blob 以确保全浏览器兼容）
 */
export async function copyTaskResultToClipboard(task: ImageTask): Promise<'image' | 'svg'> {
  if (!task.result) {
    throw new Error('图片尚未压缩完成')
  }

  if (task.result.outputFormat === 'svg') {
    const svgText = await task.result.blob.text()
    await navigator.clipboard.writeText(svgText)
    return 'svg'
  }

  if (!navigator.clipboard || typeof ClipboardItem === 'undefined') {
    throw new Error('当前浏览器环境不支持复制图片到剪贴板，请直接下载')
  }

  let pngBlob: Blob
  if (task.result.mimeType === 'image/png') {
    pngBlob = task.result.blob
  } else {
    const bitmap = await createImageBitmap(task.result.blob)
    try {
      const canvas = document.createElement('canvas')
      canvas.width = bitmap.width
      canvas.height = bitmap.height
      const ctx = canvas.getContext('2d')
      if (!ctx) throw new Error('无法创建画布转换图片')
      ctx.drawImage(bitmap, 0, 0)
      pngBlob = await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob(
          (b) => (b ? resolve(b) : reject(new Error('生成剪贴板图片失败'))),
          'image/png'
        )
      })
    } finally {
      bitmap.close()
    }
  }

  await navigator.clipboard.write([
    new ClipboardItem({
      'image/png': pngBlob,
    }),
  ])
  return 'image'
}
