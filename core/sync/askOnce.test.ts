import { describe, expect, it } from 'vitest'
import { AskOnce } from './askOnce'

function deferred() {
  let resolve!: () => void
  let reject!: (e: Error) => void
  const promise = new Promise<void>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

describe('AskOnce', () => {
  it('counts a key as asked from the start of its ask', async () => {
    const asks = new AskOnce()
    const answer = deferred()
    const done = asks.ask(['a'], () => answer.promise)
    expect(asks.has('a')).toBe(true)
    answer.resolve()
    await done
    expect(asks.has('a')).toBe(true)
  })

  it('frees a key to be asked again when its ask fails, and passes on the failure', async () => {
    const asks = new AskOnce()
    await expect(asks.ask(['a'], () => Promise.reject(new Error('offline')))).rejects.toThrow('offline')
    expect(asks.has('a')).toBe(false)
  })

  it('waits for asks that someone else started', async () => {
    const asks = new AskOnce()
    const answer = deferred()
    void asks.ask(['a'], () => answer.promise)
    let settled = false
    const waiting = asks.settled().then(() => (settled = true))
    await Promise.resolve()
    expect(settled).toBe(false)
    answer.resolve()
    await waiting
    expect(settled).toBe(true)
  })

  it('settles when an ask fails, leaving the failure to whoever started it', async () => {
    const asks = new AskOnce()
    asks.ask(['a'], () => Promise.reject(new Error('offline'))).catch(() => {})
    await expect(asks.settled()).resolves.toBeUndefined()
  })
})
