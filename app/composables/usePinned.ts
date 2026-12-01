/**
 * Whether a `sticky top-0` element sits pinned at the top of the area it scrolls in, or is
 * being pushed out past it by the end of its section.
 */
export function usePinned(el: Ref<HTMLElement | null | undefined>): Readonly<Ref<boolean>> {
  const pinned = ref(false)
  let observer: IntersectionObserver | null = null

  watch(
    el,
    element => {
      observer?.disconnect()
      observer = null
      pinned.value = false
      if (!element) return

      // The root is drawn in by a pixel at the top, so an element stuck to the top counts as
      // partly outside it. Partly outside at the bottom is an element still on its way in.
      observer = new IntersectionObserver(
        ([entry]) => {
          if (!entry?.rootBounds) return
          pinned.value = entry.intersectionRatio < 1 && entry.boundingClientRect.top < entry.rootBounds.top
        },
        { root: scrollingAncestor(element), rootMargin: '-1px 0px 0px 0px', threshold: 1 },
      )
      observer.observe(element)
    },
    { flush: 'post' },
  )
  onBeforeUnmount(() => observer?.disconnect())

  return pinned
}

function scrollingAncestor(element: HTMLElement): HTMLElement | null {
  for (let node = element.parentElement; node; node = node.parentElement) {
    const { overflowY } = getComputedStyle(node)
    if (overflowY === 'auto' || overflowY === 'scroll') return node
  }
  return null
}
