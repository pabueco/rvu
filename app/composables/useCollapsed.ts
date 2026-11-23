import { pruneCollapsed, type PruneInput } from '@core/views/collapseKeys'

const STORAGE_KEY = 'codecomms.collapsed'

function read(): Record<string, boolean> {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') as Record<string, boolean>
  }
  catch {
    return {}
  }
}

const overrides = ref<Record<string, boolean>>(read())

function save() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(overrides.value))
  }
  catch {
    // Not being able to remember this is harmless.
  }
}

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

/** Forgets groups of PRs that closed and repos that were removed. */
export function pruneCollapsedGroups(input: PruneInput) {
  const pruned = pruneCollapsed(overrides.value, input)
  if (pruned === overrides.value) return
  overrides.value = pruned
  save()
}
