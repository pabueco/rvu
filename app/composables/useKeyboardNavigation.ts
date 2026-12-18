import { readonly, ref } from 'vue'

/**
 * Whether the user is moving through the app with keys. While they are, the pane they went
 * into is outlined, as a focus ring would be. Using the pointer ends it, since a click shows
 * where they are by itself.
 */
const active = ref(false)

export function useKeyboardNavigation() {
  return {
    active: readonly(active),
    start: () => {
      active.value = true
    },
    end: () => {
      active.value = false
    },
  }
}
