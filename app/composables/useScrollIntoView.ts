type Scrollable = HTMLElement | { $el: HTMLElement } | null | undefined

// Keyboard navigation can select an item outside the visible part of a list.
export function useScrollIntoView(el: Ref<Scrollable>, active: () => boolean) {
  watch(active, isActive => {
    if (!isActive || !el.value) return

    const element = '$el' in el.value ? el.value.$el : el.value
    element.scrollIntoView({ block: 'nearest' })
  })
}
