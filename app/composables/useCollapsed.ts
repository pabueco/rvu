import { overrides, save } from './collapsed/overrides'

/**
 * Remembers what the user opened or closed, under the keys in `collapseKeys`. Kept in
 * local storage, which the menu bar's panel shares, as it has no database of its own.
 */
export function useCollapsed() {
  return {
    isCollapsed: (key: string, byDefault: boolean) => overrides.value[key] ?? byDefault,
    toggle: (key: string, byDefault: boolean) => {
      overrides.value[key] = !(overrides.value[key] ?? byDefault)
      save()
    },
    /** All at once, as Expand all and Collapse all do. */
    setCollapsed: (keys: string[], collapsed: boolean) => {
      for (const key of keys) overrides.value[key] = collapsed
      save()
    },
    expand: (key: string) => {
      if (overrides.value[key] === false) return
      overrides.value[key] = false
      save()
    },
  }
}
