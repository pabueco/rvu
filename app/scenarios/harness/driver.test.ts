import { describe, expect, it, vi } from 'vitest'
import { boot } from './driver'

describe('harness: the driver', () => {
  it('shutdown removes window listeners added after boot too', async () => {
    const app = await boot()
    const lateListener = vi.fn()
    window.addEventListener('focus', lateListener)

    app.shutdown()
    window.dispatchEvent(new Event('focus'))

    expect(lateListener).not.toHaveBeenCalled()
  })
})
