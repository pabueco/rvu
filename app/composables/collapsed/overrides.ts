import { pruneCollapsed, type PruneInput } from '@core/views/collapseKeys'

const STORAGE_KEY = 'codecomms.collapsed'

function read(): Record<string, boolean> {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') as Record<string, boolean>
  } catch {
    return {}
  }
}

/** What the user opened or closed, by key. Shared by every caller of `useCollapsed`. */
export const overrides = ref<Record<string, boolean>>(read())

export function save() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(overrides.value))
  } catch {
    // Not being able to remember this is harmless.
  }
}

/** Forgets groups of PRs that closed and repos that were removed. */
export function pruneCollapsedGroups(input: PruneInput) {
  const pruned = pruneCollapsed(overrides.value, input)
  if (pruned === overrides.value) return
  overrides.value = pruned
  save()
}
