/** Where a place of a comment, or a band of changes, sits in a rendered document, in pixels from the text's top. */
export interface PlaceBox {
  kind: 'words' | 'blocks'
  top: number
  bottom: number
}

/** The boxes of every place and band drawn in the text, by `<comment id>/<index of the place>` or `change/<index>`, as `annotateDocument` names them. */
function boxesIn(text: HTMLElement): Map<string, PlaceBox> {
  const boxes = new Map<string, PlaceBox>()
  const origin = text.getBoundingClientRect().top

  for (const element of text.querySelectorAll<HTMLElement>('[data-places]')) {
    const kind = element.tagName === 'MARK' ? 'words' : 'blocks'
    // The first of the lines that marked words run over, as their card and line go there.
    const rect = kind === 'words' ? element.getClientRects()[0] : element.getBoundingClientRect()
    if (!rect) continue

    for (const key of element.dataset.places!.split(' ')) {
      const before = boxes.get(key)
      if (before?.kind === 'words') continue
      boxes.set(key, { kind, top: before?.top ?? rect.top - origin, bottom: rect.bottom - origin })
    }
  }
  return boxes
}

/** Measures the places again as the text renders or changes size, such as when an image loads. */
export function useCommentPlaces(
  text: Ref<HTMLElement | null>,
  html: () => string,
): Readonly<Ref<Map<string, PlaceBox>>> {
  const boxes = shallowRef(new Map<string, PlaceBox>())
  const measure = () => {
    if (text.value) boxes.value = boxesIn(text.value)
  }

  const resized = new ResizeObserver(measure)
  watch(
    text,
    (element, previous) => {
      if (previous) resized.unobserve(previous)
      if (element) resized.observe(element)
    },
    { flush: 'post', immediate: true },
  )
  watch(html, measure, { flush: 'post' })
  onBeforeUnmount(() => resized.disconnect())

  return boxes
}
