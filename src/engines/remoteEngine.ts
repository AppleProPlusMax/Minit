import type {
  CompressionEngine,
  CompressionOptions,
  CompressionResult,
  ProgressCallback,
} from './types'

export interface RemoteQueueConfig {
  enabled: boolean
  apiBaseUrl: string
  /** 超过该字节数时路由到云端异步队列（例如 25MB） */
  sizeThresholdBytes: number
}

/**
 * Phase 2 预留：服务端异步队列引擎
 *
 * 接入步骤（前端 UI 无需改动）：
 * 1. 配置 apiBaseUrl 并将 enabled 设为 true
 * 2. 实现 POST /api/jobs 提交上传 -> 获取 jobId
 * 3. 通过 EventSource (SSE) 或轮询 GET /api/jobs/:id 回调 onProgress
 * 4. 完成后拉取 GET /api/jobs/:id/download 返回 CompressionResult
 */
export class RemoteQueueEngine implements CompressionEngine {
  readonly mode = 'cloud' as const
  private readonly config: RemoteQueueConfig

  constructor(config?: Partial<RemoteQueueConfig>) {
    this.config = {
      enabled: false,
      apiBaseUrl: '',
      sizeThresholdBytes: 25 * 1024 * 1024,
      ...config,
    }
  }

  canHandle(file: File): boolean {
    if (!this.config.enabled || !this.config.apiBaseUrl) {
      return false
    }
    return file.size >= this.config.sizeThresholdBytes
  }

  async compress(
    _taskId: string,
    _file: File,
    _options: CompressionOptions,
    _onProgress: ProgressCallback,
    _signal?: AbortSignal
  ): Promise<CompressionResult> {
    throw new Error('云端异步队列引擎尚未启用（Phase 2 扩展入口）')
  }
}
