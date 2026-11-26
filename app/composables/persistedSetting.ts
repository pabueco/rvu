import { shallowRef, type Ref } from 'vue'
import { services } from './workspace/services'

export interface PersistedSetting<T> {
  value: Readonly<Ref<T>>
  /** Reads the saved value. Until then, and when nothing was saved, it's the default. */
  load: () => Promise<void>
  set: (next: T) => Promise<void>
}

interface PersistedSettingOptions<T> {
  /** What a saved value loads as, such as one merged over the defaults. */
  fromStored?: (stored: T | null) => T
  /** What a new value is saved as, such as one clamped into range. Not applied on load. */
  normalize?: (next: T) => T
}

/**
 * One value in the settings table. Reads the store only when loading or saving,
 * so it can be made before the services exist.
 */
export function persistedSetting<T>(
  key: string,
  defaultValue: T,
  options: PersistedSettingOptions<T> = {},
): PersistedSetting<T> {
  const { fromStored = stored => stored ?? defaultValue, normalize = next => next } = options
  const value = shallowRef<T>(defaultValue)

  async function load() {
    value.value = fromStored(await services().store.getSetting<T>(key))
  }

  async function set(next: T) {
    value.value = normalize(next)
    await services().store.setSetting(key, value.value)
  }

  return { value, load, set }
}
