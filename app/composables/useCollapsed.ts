const STORAGE_KEY = 'codecomms.collapsed'

function read(): Record<string, boolean> {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}')
  }
  catch {
    return {}
  }
}

const overrides = ref<Record<string, boolean>>(read())

/** Remembers what the user opened or closed. Only a convenience, so it stays per-browser. */
export function useCollapsed() {
  return {
    isCollapsed: (key: string, byDefault: boolean) => overrides.value[key] ?? byDefault,
    toggle(key: string, byDefault: boolean) {
      overrides.value[key] = !(overrides.value[key] ?? byDefault)
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(overrides.value))
      }
      catch {
        // Not being able to remember this is harmless.
      }
    },
  }
}
