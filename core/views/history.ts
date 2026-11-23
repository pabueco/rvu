/** Where the viewer has been, for going back and forward the way a browser does. */
export interface History<T> {
  entries: T[]
  index: number
}

const MAX_ENTRIES = 100

export const startHistory = <T>(entry: T): History<T> => ({ entries: [entry], index: 0 })

/**
 * A push drops what was ahead, as going somewhere new does in a browser. A replace
 * changes where the viewer is without making a step to go back through.
 */
export function visit<T>(history: History<T>, entry: T, mode: 'push' | 'replace'): History<T> {
  if (mode === 'replace') {
    const entries = [...history.entries]
    entries[history.index] = entry
    return { entries, index: history.index }
  }
  const entries = [...history.entries.slice(0, history.index + 1), entry].slice(-MAX_ENTRIES)
  return { entries, index: entries.length - 1 }
}

/** The nearest entry that can still be shown, dropping the ones on the way that can't. */
export function move<T>(
  history: History<T>,
  delta: 1 | -1,
  isAvailable: (entry: T) => boolean,
): { history: History<T>; entry: T } | null {
  const entries = [...history.entries]
  let index = history.index + delta
  while (index >= 0 && index < entries.length) {
    const entry = entries[index]!
    if (isAvailable(entry)) return { history: { entries, index }, entry }
    entries.splice(index, 1)
    if (delta < 0) index--
  }
  return null
}
