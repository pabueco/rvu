import { LlmError, type LlmProvider, type LlmRequest } from './provider'

export interface LlmQueue {
  /**
   * Lower priorities run first. Asking again with a key that's still queued or
   * running gets the same answer, without another request.
   */
  request(key: string, request: LlmRequest, priority?: number): Promise<string>
  /** Drops everything that hasn't started. */
  clear(): void
}

interface Job {
  key: string
  request: LlmRequest
  priority: number
  order: number
  promise: Promise<string>
  resolve(value: string): void
  reject(reason: unknown): void
}

/**
 * Runs one request at a time, because local models are slow and take the whole
 * machine's attention. Features ask this and don't know which provider answers.
 */
export function createLlmQueue(provider: () => LlmProvider | null): LlmQueue {
  const waiting: Job[] = []
  const active = new Map<string, Job>()
  let running = false
  let order = 0

  async function drain() {
    if (running) return
    running = true
    while (waiting.length) {
      waiting.sort((a, b) => a.priority - b.priority || a.order - b.order)
      const job = waiting.shift()!
      try {
        const current = provider()
        if (!current) throw new LlmError('unavailable', 'No AI provider is selected.')
        job.resolve(await current.generate(job.request))
      }
      catch (error) {
        job.reject(error)
      }
      finally {
        active.delete(job.key)
      }
    }
    running = false
  }

  return {
    request(key, request, priority = 0) {
      const existing = active.get(key)
      if (existing) return existing.promise

      let resolve!: Job['resolve']
      let reject!: Job['reject']
      const promise = new Promise<string>((res, rej) => {
        resolve = res
        reject = rej
      })
      const job: Job = { key, request, priority, order: order++, promise, resolve, reject }
      active.set(key, job)
      waiting.push(job)
      void drain()
      return promise
    },

    clear() {
      for (const job of waiting.splice(0)) {
        active.delete(job.key)
        job.reject(new LlmError('cancelled', 'Cancelled.'))
      }
    },
  }
}
