import { beforeEach, describe, expect, it, vi } from 'vitest'
import { persistedSetting } from './persistedSetting'

const saved = new Map<string, unknown>()
let reading = Promise.resolve()

vi.mock('../workspace/services', () => ({
  services: () => ({
    store: {
      getSetting: async (key: string) => {
        const value = saved.get(key) ?? null
        await reading
        return value
      },
      setSetting: async (key: string, value: unknown) => {
        saved.set(key, value)
      },
    },
  }),
}))

describe('persistedSetting', () => {
  beforeEach(() => {
    saved.clear()
    reading = Promise.resolve()
  })

  it('is the default until loaded, and when nothing was saved', async () => {
    const setting = persistedSetting('size', 3)
    expect(setting.ref.value).toBe(3)

    await setting.load()
    expect(setting.ref.value).toBe(3)
  })

  it('saves what it is set to, and loads it again', async () => {
    await persistedSetting('size', 3).set(5)

    const again = persistedSetting('size', 3)
    await again.load()
    expect(again.ref.value).toBe(5)
  })

  it('keeps a value set while the saved one is being read', async () => {
    saved.set('size', 4)
    let finishReading = () => {}
    reading = new Promise(resolve => (finishReading = resolve))
    const setting = persistedSetting('size', 3)

    const loading = setting.load()
    await setting.set(5)
    finishReading()
    await loading

    expect(setting.ref.value).toBe(5)
  })

  it('loads a saved value through fromStored', async () => {
    saved.set('sizes', { a: 2 })
    const setting = persistedSetting('sizes', { a: 1, b: 1 }, { fromStored: stored => ({ a: 1, b: 1, ...stored }) })

    await setting.load()
    expect(setting.ref.value).toEqual({ a: 2, b: 1 })
  })

  it('normalizes what is set, and not what loads', async () => {
    saved.set('size', 99)
    const setting = persistedSetting('size', 3, { normalize: next => Math.min(next, 10) })

    await setting.load()
    expect(setting.ref.value).toBe(99)

    await setting.set(42)
    expect(setting.ref.value).toBe(10)
    expect(saved.get('size')).toBe(10)
  })
})
