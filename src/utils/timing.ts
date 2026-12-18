/**
 * 通用防抖 / 节流 / 动画帧节流工具
 * 所有封装均提供 cancel() 便于在组件卸载或任务中止时彻底清理定时器。
 */

export interface CancellableFn<TArgs extends unknown[]> {
  (...args: TArgs): void
  cancel: () => void
  flush?: () => void
}

/**
 * 防抖（Debounce）：连续触发时重置等待计时，仅在停止触发 waitMs 后执行最后一次调用。
 */
export function debounce<TArgs extends unknown[]>(
  fn: (...args: TArgs) => void,
  waitMs: number
): CancellableFn<TArgs> & { flush: () => void } {
  let timer: ReturnType<typeof setTimeout> | null = null
  let lastArgs: TArgs | null = null

  const debounced = (...args: TArgs) => {
    lastArgs = args
    if (timer !== null) {
      clearTimeout(timer)
    }
    timer = setTimeout(() => {
      timer = null
      const pending = lastArgs
      lastArgs = null
      if (pending) {
        fn(...pending)
      }
    }, waitMs)
  }

  debounced.cancel = () => {
    if (timer !== null) {
      clearTimeout(timer)
      timer = null
    }
    lastArgs = null
  }

  debounced.flush = () => {
    if (timer !== null) {
      clearTimeout(timer)
      timer = null
      const pending = lastArgs
      lastArgs = null
      if (pending) {
        fn(...pending)
      }
    }
  }

  return debounced
}

export interface ThrottleOptions {
  /** 窗口起始是否立即执行（默认 true，确保按钮/首次进度零延迟） */
  leading?: boolean
  /** 窗口结束后是否补发最后一次被节流的调用（默认 false；进度条场景建议 true） */
  trailing?: boolean
}

/**
 * 节流（Throttle）：在 intervalMs 时间窗内至多执行一次，支持 leading 与 trailing 精准控制。
 */
export function throttle<TArgs extends unknown[]>(
  fn: (...args: TArgs) => void,
  intervalMs: number,
  options: ThrottleOptions = {}
): CancellableFn<TArgs> {
  const { leading = true, trailing = false } = options
  let lastExecTime = 0
  let trailingTimer: ReturnType<typeof setTimeout> | null = null
  let trailingArgs: TArgs | null = null

  const invoke = (args: TArgs) => {
    lastExecTime = Date.now()
    fn(...args)
  }

  const throttled = (...args: TArgs) => {
    const now = Date.now()
    if (lastExecTime === 0 && !leading) {
      lastExecTime = now
    }

    const remaining = intervalMs - (now - lastExecTime)

    if (remaining <= 0 || remaining > intervalMs) {
      if (trailingTimer !== null) {
        clearTimeout(trailingTimer)
        trailingTimer = null
      }
      trailingArgs = null
      invoke(args)
    } else if (trailing) {
      trailingArgs = args
      if (trailingTimer === null) {
        trailingTimer = setTimeout(() => {
          trailingTimer = null
          const pending = trailingArgs
          trailingArgs = null
          if (pending) {
            invoke(pending)
          }
        }, remaining)
      }
    }
  }

  throttled.cancel = () => {
    if (trailingTimer !== null) {
      clearTimeout(trailingTimer)
      trailingTimer = null
    }
    trailingArgs = null
    lastExecTime = 0
  }

  return throttled
}

/**
 * 动画帧节流（rAF Throttle）：每帧至多执行一次，专为高频拖拽、ResizeObserver 等视觉同步设计。
 */
export function rafThrottle<TArgs extends unknown[]>(
  fn: (...args: TArgs) => void
): CancellableFn<TArgs> & { flush: () => void } {
  let rafId: number | null = null
  let latestArgs: TArgs | null = null

  const throttled = (...args: TArgs) => {
    latestArgs = args
    if (rafId === null) {
      rafId = window.requestAnimationFrame(() => {
        rafId = null
        const pending = latestArgs
        latestArgs = null
        if (pending) {
          fn(...pending)
        }
      })
    }
  }

  throttled.cancel = () => {
    if (rafId !== null) {
      window.cancelAnimationFrame(rafId)
      rafId = null
    }
    latestArgs = null
  }

  throttled.flush = () => {
    if (rafId !== null) {
      window.cancelAnimationFrame(rafId)
      rafId = null
      const pending = latestArgs
      latestArgs = null
      if (pending) {
        fn(...pending)
      }
    }
  }

  return throttled
}
