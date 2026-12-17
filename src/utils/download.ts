import type { ImageTask } from '../engines/types'
import { buildOutputFilename } from './format'

export function triggerBlobDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  // 延迟释放以确保浏览器开始下载
  window.setTimeout(() => URL.revokeObjectURL(url), 1500)
}

export function downloadSingleTask(task: ImageTask, addSuffix = false) {
  if (!task.result) return
  const filename = buildOutputFilename(task.name, task.result.outputFormat, addSuffix)
  triggerBlobDownload(task.result.blob, filename)
}

export async function downloadTasksAsZip(
  tasks: ImageTask[],
  addSuffix = false
): Promise<number> {
  const doneTasks = tasks.filter((t) => t.status === 'done' && t.result)
  if (doneTasks.length === 0) return 0

  // 按需懒加载 JSZip，显著缩小首屏主包体积
  const { default: JSZip } = await import('jszip')
  const zip = new JSZip()
  const usedNames = new Map<string, number>()

  for (const task of doneTasks) {
    if (!task.result) continue
    let filename = buildOutputFilename(task.name, task.result.outputFormat, addSuffix)
    const lowerKey = filename.toLowerCase()
    const count = usedNames.get(lowerKey) ?? 0
    if (count > 0) {
      const dotIdx = filename.lastIndexOf('.')
      const base = dotIdx > 0 ? filename.slice(0, dotIdx) : filename
      const ext = dotIdx > 0 ? filename.slice(dotIdx) : ''
      filename = `${base} (${count + 1})${ext}`
    }
    usedNames.set(lowerKey, count + 1)

    zip.file(filename, task.result.blob)
  }

  const zipBlob = await zip.generateAsync({
    type: 'blob',
    compression: 'STORE', // 图片本身已压缩，STORE 模式打包几乎瞬时完成
  })

  const stamp = new Date().toISOString().slice(0, 10)
  triggerBlobDownload(zipBlob, `minit-${stamp}-${doneTasks.length}files.zip`)
  return doneTasks.length
}
