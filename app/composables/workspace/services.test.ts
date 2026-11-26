import { beforeEach, describe, expect, it, vi } from 'vitest'

// Module state, so each test gets a fresh copy.
let services: typeof import('./services')

describe('runReadyCallbacks', () => {
  beforeEach(async () => {
    vi.resetModules()
    services = await import('./services')
  })

  it('runs the rest after one fails, and returns what failed', async () => {
    const ran: string[] = []
    const broken = new Error('broken')
    services.whenReady(() => {
      ran.push('first')
    })
    services.whenReady(() => {
      throw broken
    })
    services.whenReady(async () => {
      ran.push('third')
    })

    expect(await services.runReadyCallbacks()).toEqual([broken])
    expect(ran).toEqual(['first', 'third'])
  })

  it('counts as ready after a failure, so later callbacks run at once', async () => {
    services.whenReady(() => {
      throw new Error('broken')
    })
    await services.runReadyCallbacks()

    const later = vi.fn()
    services.whenReady(later)
    expect(later).toHaveBeenCalledOnce()
  })

  it('logs a failure of a callback added after startup, instead of leaving it unhandled', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    await services.runReadyCallbacks()

    services.whenReady(async () => {
      throw new Error('broken')
    })
    await vi.waitFor(() => expect(log).toHaveBeenCalledOnce())
    log.mockRestore()
  })

  it('never runs a callback twice', async () => {
    const callback = vi.fn()
    services.whenReady(callback)

    await services.runReadyCallbacks()
    await services.runReadyCallbacks()
    expect(callback).toHaveBeenCalledOnce()
  })
})
