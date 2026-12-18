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
  // 留足 60 秒释放，避免开启“下载前询问保存位置”弹窗或慢速磁盘时提前失效导致下载失败
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000)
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
  const usedNames = new Set<string>()

  for (const task of doneTasks) {
    if (!task.result) continue
    const initialName = buildOutputFilename(
      task.name,
      task.result.outputFormat,
      addSuffix
    )
    const dotIdx = initialName.lastIndexOf('.')
    const base = dotIdx > 0 ? initialName.slice(0, dotIdx) : initialName
    const ext = dotIdx > 0 ? initialName.slice(dotIdx) : ''

    let candidate = initialName
    let suffixNum = 2
    // 严格判重直到未占用，杜绝存在 photo (2).png 时发生静默覆盖丢图
    while (usedNames.has(candidate.toLowerCase())) {
      candidate = `${base} (${suffixNum})${ext}`
      suffixNum += 1
    }
    usedNames.add(candidate.toLowerCase())

    zip.file(candidate, task.result.blob)
  }

  const zipBlob = await zip.generateAsync({
    type: 'blob',
    compression: 'STORE', // 图片本身已压缩，STORE 模式打包几乎瞬时完成
  })

  const stamp = new Date().toISOString().slice(0, 10)
  triggerBlobDownload(zipBlob, `minit-${stamp}-${doneTasks.length}files.zip`)
  return doneTasks.length
}
