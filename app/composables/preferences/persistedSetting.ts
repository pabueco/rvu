import { shallowRef, type Ref } from 'vue'
import { services } from '../workspace/services'

interface PersistedSetting<T> {
  ref: Readonly<Ref<T>>
  /** Reads the saved value. Until then, and when nothing was saved, it's the default. */
  load: () => Promise<void>
  set: (next: T) => Promise<void>
}

interface PersistedSettingOptions<T> {
  /** What a saved value loads as, such as one merged over the defaults. What was saved may predate fields the value has now. */
  fromStored?: (stored: Partial<T> | null) => T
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
  const { fromStored, normalize = next => next } = options
  const current = shallowRef<T>(defaultValue)
  let timesSet = 0

  async function load() {
    const before = timesSet
    const stored = await services().store.getSetting<T>(key)
    // Set while it was read, so what was read is older.
    if (timesSet !== before) return

    current.value = fromStored ? fromStored(stored) : (stored ?? defaultValue)
  }

  async function set(next: T) {
    timesSet++
    current.value = normalize(next)
    await services().store.setSetting(key, current.value)
  }

  return { ref: current, load, set }
}
