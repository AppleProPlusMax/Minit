import { LocalWorkerEngine } from './localEngine'
import { RemoteQueueEngine } from './remoteEngine'
import type {
  CompressionEngine,
  CompressionOptions,
  CompressionResult,
  ExecutionMode,
  ProgressCallback,
} from './types'

/**
 * 引擎路由器：
 * 根据文件特征和运行配置决定交由浏览器本地 Worker 还是云端异步队列处理。
 */
export class EngineRouter {
  private readonly localEngine: LocalWorkerEngine
  private readonly remoteEngine: RemoteQueueEngine

  constructor(
    localEngine = new LocalWorkerEngine(),
    remoteEngine = new RemoteQueueEngine()
  ) {
    this.localEngine = localEngine
    this.remoteEngine = remoteEngine
  }

  resolve(file: File, options: CompressionOptions): CompressionEngine {
    if (this.remoteEngine.canHandle(file)) {
      return this.remoteEngine
    }
    if (this.localEngine.canHandle(file)) {
      return this.localEngine
    }
    // 兜底交由本地引擎统一返回友好的格式错误提示
    void options
    return this.localEngine
  }

  predictMode(file: File, options: CompressionOptions): ExecutionMode {
    return this.resolve(file, options).mode
  }

  compress(
    taskId: string,
    file: File,
    options: CompressionOptions,
    onProgress: ProgressCallback,
    signal?: AbortSignal
  ): Promise<CompressionResult> {
    const engine = this.resolve(file, options)
    return engine.compress(taskId, file, options, onProgress, signal)
  }
}

export const engineRouter = new EngineRouter()
