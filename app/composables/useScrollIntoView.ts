import { watch, type Ref } from 'vue'

type Scrollable = HTMLElement | { $el: HTMLElement } | null | undefined

function scrollToNearest(target: Scrollable) {
  if (!target) return

  const element = '$el' in target ? target.$el : target
  element.scrollIntoView({ block: 'nearest' })
}

/**
 * Keyboard navigation can select an item outside the visible part of a list, and a list can
 * appear with its selected item further down, as when coming back to its tab.
 *
 * A page read from the top, as Activity is, passes `onAppear: false`: only moving the
 * highlight scrolls. Its highlighted item coming back, when a filter brings it back or the
 * viewer returns to the page, leaves the page where it is.
 */
export function useScrollIntoView(el: Ref<Scrollable>, active: () => boolean, { onAppear = true } = {}) {
  if (onAppear) {
    watch(() => (active() ? el.value : null), scrollToNearest, { flush: 'post' })
    return
  }

  watch(
    active,
    isActive => {
      if (isActive) scrollToNearest(el.value)
    },
    { flush: 'post' },
  )
}
