/**
 * 从拖拽的 DataTransfer 中提取文件（支持递归读取拖入的文件夹）
 */
export async function extractFilesFromDataTransfer(
  dataTransfer: DataTransfer
): Promise<File[]> {
  const items = Array.from(dataTransfer.items || [])
  const entries = items
    .map((item) => item.webkitGetAsEntry?.())
    .filter((entry): entry is FileSystemEntry => entry !== null && entry !== undefined)

  if (entries.length === 0) {
    return Array.from(dataTransfer.files || [])
  }

  const collected: File[] = []

  async function walkEntry(entry: FileSystemEntry): Promise<void> {
    if (entry.isFile) {
      const fileEntry = entry as FileSystemFileEntry
      const file = await new Promise<File | null>((resolve) => {
        fileEntry.file(
          (f) => resolve(f),
          () => resolve(null)
        )
      })
      if (file) collected.push(file)
      return
    }

    if (entry.isDirectory) {
      const dirEntry = entry as FileSystemDirectoryEntry
      const reader = dirEntry.createReader()
      const readBatch = (): Promise<FileSystemEntry[]> =>
        new Promise((resolve) => {
          reader.readEntries(
            (batch) => resolve(batch),
            () => resolve([])
          )
        })

      while (true) {
        const batch = await readBatch()
        if (batch.length === 0) break
        for (const child of batch) {
          await walkEntry(child)
        }
      }
    }
  }

  for (const entry of entries) {
    await walkEntry(entry)
  }

  return collected
}

/**
 * 从剪贴板粘贴事件中提取图片文件
 */
export function extractImagesFromClipboard(clipboardData: DataTransfer | null): File[] {
  if (!clipboardData) return []
  const files: File[] = []
  const items = Array.from(clipboardData.items || [])

  for (const item of items) {
    if (item.kind === 'file') {
      const file = item.getAsFile()
      if (file) {
        // 剪贴板截图常命名为 image.png，附带时间戳便于批量区分
        if (!file.name || file.name === 'image.png') {
          const ext = file.type.split('/')[1]?.replace('jpeg', 'jpg') || 'png'
          const stamp = new Date().toISOString().replace(/[-:T.Z]/g, '').slice(0, 14)
          files.push(new File([file], `clipboard-${stamp}.${ext}`, { type: file.type }))
        } else {
          files.push(file)
        }
      }
    }
  }

  return files
}
