/** The width of an element, once it is there and as it resizes. */
export function useElementWidth(el: Ref<HTMLElement | null | undefined>): Readonly<Ref<number>> {
  const width = ref(0)
  const resized = new ResizeObserver(([entry]) => {
    if (entry) width.value = entry.contentRect.width
  })

  // Sync, so the width is read while the element is attached, before the parent's `onMounted`.
  // A diff then doesn't first draw inline and then move its comments aside.
  watch(
    el,
    (element, previous) => {
      if (previous) resized.unobserve(previous)
      if (!element) return

      width.value = element.clientWidth
      resized.observe(element)
    },
    { flush: 'sync' },
  )
  onBeforeUnmount(() => resized.disconnect())

  return width
}
