type Scrollable = HTMLElement | { $el: HTMLElement } | null | undefined

// Keyboard navigation can select an item outside the visible part of a list, and a list can
// appear with its selected item further down, as when coming back to its tab.
export function useScrollIntoView(el: Ref<Scrollable>, active: () => boolean) {
  watch(
    () => (active() ? el.value : null),
    target => {
      if (!target) return

      const element = '$el' in target ? target.$el : target
      element.scrollIntoView({ block: 'nearest' })
    },
    { flush: 'post' },
  )
}
