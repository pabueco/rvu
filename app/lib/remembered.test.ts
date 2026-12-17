import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { remembered } from './remembered'

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

describe('remembered', () => {
  it('reads once per key', async () => {
    const cache = new Map<string, Promise<string>>()
    const read = vi.fn(async () => 'a')

    expect(await Promise.all([remembered(cache, 'k', read), remembered(cache, 'k', read)])).toEqual(['a', 'a'])
    expect(read).toHaveBeenCalledTimes(1)
  })

  it('forgets an answer once it was kept long enough', async () => {
    const cache = new Map<string, Promise<string>>()
    const read = vi.fn(async () => 'a')
    const ask = () => remembered(cache, 'k', read, 1000)

    await ask()
    await vi.advanceTimersByTimeAsync(999)
    await ask()
    expect(read).toHaveBeenCalledTimes(1)

    await vi.advanceTimersByTimeAsync(1)
    await ask()
    expect(read).toHaveBeenCalledTimes(2)
  })

  it('never keeps a failed read', async () => {
    const cache = new Map<string, Promise<string>>()
    const read = vi.fn<() => Promise<string>>().mockRejectedValueOnce(new Error('down')).mockResolvedValue('a')

    await expect(remembered(cache, 'k', read, 1000)).rejects.toThrow('down')
    expect(await remembered(cache, 'k', read, 1000)).toBe('a')
  })
})
