import { linkTarget, type LinkTarget } from '@core/domain/linkTargets'

const OPEN_AFTER_MS = 300
const CLOSE_AFTER_MS = 150

export interface HoveredLink {
  element: HTMLAnchorElement
  target: LinkTarget
}

const isInPopover = (element: Element) => element.closest('[data-link-peek]') !== null

/** The link to peek at under the pointer. Not one in the header of code GitHub unfolded, as its lines are right below. */
function peekableLink(element: Element): HoveredLink | null {
  const link = element.closest<HTMLAnchorElement>('.markdown-body a[href]')
  if (!link || link.closest('.Box-header')) return null

  const target = linkTarget(link.href)
  return target && { element: link, target }
}

/**
 * The link the pointer rests on, until it leaves both the link and the popover, which is marked
 * with `data-link-peek`. Listens on the document while its component is mounted.
 */
export function useHoveredLink(): { hovered: Readonly<ShallowRef<HoveredLink | null>>; close: () => void } {
  const hovered = shallowRef<HoveredLink | null>(null)

  let opening: { element: HTMLAnchorElement; timer: number } | null = null
  let closingTimer: number | null = null

  function stopOpening() {
    if (opening) clearTimeout(opening.timer)
    opening = null
  }

  function stopClosing() {
    if (closingTimer !== null) clearTimeout(closingTimer)
    closingTimer = null
  }

  function openSoon(link: HoveredLink) {
    if (opening?.element === link.element) return

    stopOpening()
    const timer = window.setTimeout(() => {
      opening = null
      if (link.element.isConnected) hovered.value = link
    }, OPEN_AFTER_MS)
    opening = { element: link.element, timer }
  }

  function closeSoon() {
    if (!hovered.value || closingTimer !== null) return

    closingTimer = window.setTimeout(() => {
      closingTimer = null
      hovered.value = null
    }, CLOSE_AFTER_MS)
  }

  function close() {
    stopOpening()
    stopClosing()
    hovered.value = null
  }

  function onPointerOver(event: PointerEvent) {
    // Text is being selected across the link.
    if (event.buttons !== 0) return

    const element = event.target as Element

    if (isInPopover(element) || hovered.value?.element.contains(element)) {
      stopOpening()
      stopClosing()
      return
    }

    const link = peekableLink(element)
    if (link) openSoon(link)
    else stopOpening()
    closeSoon()
  }

  /** Out of the window, where no other element reports the pointer. */
  function onPointerLeave() {
    stopOpening()
    closeSoon()
  }

  /** A shortcut can take the link away without the pointer moving. Not with ⌘, which copies text from the popover. */
  function onKeyDown(event: KeyboardEvent) {
    if (!event.metaKey) close()
  }

  /** Clicking a link opens the browser, and the popover shouldn't turn up behind it. */
  function onPointerDown(event: PointerEvent) {
    if (!isInPopover(event.target as Element)) close()
  }

  onMounted(() => {
    document.addEventListener('pointerover', onPointerOver)
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown, { capture: true })
    document.documentElement.addEventListener('pointerleave', onPointerLeave)
  })
  onUnmounted(() => {
    document.removeEventListener('pointerover', onPointerOver)
    document.removeEventListener('pointerdown', onPointerDown)
    document.removeEventListener('keydown', onKeyDown, { capture: true })
    document.documentElement.removeEventListener('pointerleave', onPointerLeave)
    close()
  })

  return { hovered, close }
}
