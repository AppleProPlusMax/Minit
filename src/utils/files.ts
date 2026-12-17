import { MAX_BATCH_SCAN_FILES, MAX_DIRECTORY_DEPTH } from './security'

const MIME_TO_EXT: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/avif': 'avif',
  'image/svg+xml': 'svg',
}

let clipboardSeq = 0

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

  async function walkEntry(entry: FileSystemEntry, depth: number): Promise<void> {
    if (collected.length >= MAX_BATCH_SCAN_FILES || depth > MAX_DIRECTORY_DEPTH) {
      return
    }

    if (entry.isFile) {
      const fileEntry = entry as FileSystemFileEntry
      const file = await new Promise<File | null>((resolve) => {
        fileEntry.file(
          (f) => resolve(f),
          () => resolve(null)
        )
      })
      if (file && collected.length < MAX_BATCH_SCAN_FILES) {
        collected.push(file)
      }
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

      while (collected.length < MAX_BATCH_SCAN_FILES) {
        const batch = await readBatch()
        if (batch.length === 0) break
        for (const child of batch) {
          if (collected.length >= MAX_BATCH_SCAN_FILES) break
          await walkEntry(child, depth + 1)
        }
      }
    }
  }

  for (const entry of entries) {
    if (collected.length >= MAX_BATCH_SCAN_FILES) break
    await walkEntry(entry, 0)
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
        const lowerName = (file.name || '').toLowerCase()
        const isGenericClipboardName =
          !lowerName || lowerName === 'image.png' || lowerName === 'image.jpg' || lowerName === 'image.jpeg'

        if (isGenericClipboardName) {
          clipboardSeq += 1
          const ext = MIME_TO_EXT[file.type.toLowerCase()] || 'png'
          const stamp = new Date().toISOString().replace(/[-:T.Z]/g, '').slice(0, 14)
          files.push(
            new File([file], `clipboard-${stamp}-${clipboardSeq}.${ext}`, {
              type: file.type,
            })
          )
        } else {
          files.push(file)
        }
      }
    }
  }

  return files
}
