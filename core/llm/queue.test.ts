import { describe, expect, it } from 'vitest'
import { LlmError, type LlmProvider, type LlmRequest } from './provider'
import { createLlmQueue } from './queue'

const req = (prompt: string): LlmRequest => ({ system: '', prompt, maxTokens: 10 })

/** A provider whose calls finish when the test says so. */
function manualProvider() {
  const calls: { prompt: string; finish(answer?: string): void; fail(error: Error): void }[] = []
  let running = 0
  let maxRunning = 0
  const provider: LlmProvider = {
    id: 'fake',
    label: 'Fake',
    status: async () => ({ kind: 'ready' }),
    generate: request =>
      new Promise((resolve, reject) => {
        running++
        maxRunning = Math.max(maxRunning, running)
        calls.push({
          prompt: request.prompt,
          finish(answer = `answer to ${request.prompt}`) {
            running--
            resolve(answer)
          },
          fail(error) {
            running--
            reject(error)
          },
        })
      }),
  }
  return { provider, calls, maxRunning: () => maxRunning }
}

const settle = () => new Promise(resolve => setTimeout(resolve, 0))

describe('createLlmQueue', () => {
  it('runs one request at a time', async () => {
    const { provider, calls, maxRunning } = manualProvider()
    const queue = createLlmQueue(() => provider)
    const a = queue.request('a', req('a'))
    const b = queue.request('b', req('b'))
    await settle()
    expect(calls).toHaveLength(1)
    calls[0]!.finish()
    await expect(a).resolves.toBe('answer to a')
    await settle()
    calls[1]!.finish()
    await expect(b).resolves.toBe('answer to b')
    expect(maxRunning()).toBe(1)
  })

  it('runs lower priorities first, and equal ones in order', async () => {
    const { provider, calls } = manualProvider()
    const queue = createLlmQueue(() => provider)
    void queue.request('first', req('first'), 5)
    void queue.request('later', req('later'), 3)
    void queue.request('urgent', req('urgent'), 0)
    void queue.request('later2', req('later2'), 3)
    for (let i = 0; i < 4; i++) {
      await settle()
      calls[i]!.finish()
    }
    await settle()
    expect(calls.map(c => c.prompt)).toEqual(['first', 'urgent', 'later', 'later2'])
  })

  it('answers a repeated key once', async () => {
    const { provider, calls } = manualProvider()
    const queue = createLlmQueue(() => provider)
    const a = queue.request('k', req('a'))
    const b = queue.request('k', req('b'))
    await settle()
    calls[0]!.finish()
    expect(await a).toBe(await b)
    expect(calls).toHaveLength(1)
  })

  it('asks again once a key has finished', async () => {
    const { provider, calls } = manualProvider()
    const queue = createLlmQueue(() => provider)
    const a = queue.request('k', req('a'))
    await settle()
    calls[0]!.finish()
    await a
    void queue.request('k', req('a'))
    await settle()
    expect(calls).toHaveLength(2)
  })

  it('carries on after a failure', async () => {
    const { provider, calls } = manualProvider()
    const queue = createLlmQueue(() => provider)
    const a = queue.request('a', req('a'))
    const b = queue.request('b', req('b'))
    await settle()
    calls[0]!.fail(new LlmError('refused', 'no'))
    await expect(a).rejects.toMatchObject({ kind: 'refused' })
    await settle()
    calls[1]!.finish()
    await expect(b).resolves.toBe('answer to b')
  })

  it('fails when no provider is selected, and asks again later', async () => {
    const { provider, calls } = manualProvider()
    let current: LlmProvider | null = null
    const queue = createLlmQueue(() => current)
    await expect(queue.request('a', req('a'))).rejects.toMatchObject({ kind: 'unavailable' })
    current = provider
    void queue.request('a', req('a'))
    await settle()
    expect(calls).toHaveLength(1)
  })

  it("clear cancels what hasn't started, and leaves what has", async () => {
    const { provider, calls } = manualProvider()
    const queue = createLlmQueue(() => provider)
    const running = queue.request('running', req('running'))
    const waiting = queue.request('waiting', req('waiting'))
    await settle()
    queue.clear()
    await expect(waiting).rejects.toMatchObject({ kind: 'cancelled' })
    calls[0]!.finish()
    await expect(running).resolves.toBe('answer to running')
    expect(calls).toHaveLength(1)
  })
})
