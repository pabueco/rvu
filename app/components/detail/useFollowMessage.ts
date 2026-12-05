import type { TimelineItem } from '@core/domain/threadTimeline'

/** How far below the pane's top a followed message stops, as the pane's own padding. */
const PANE_PADDING = 16

/**
 * Keeps the thread's pane on the message it was opened at, or on the viewer's reply once
 * that shows up. Images load late and push the message down, and a draft's editor grows
 * and shrinks the pane, so this stays on the message until the viewer takes over. The
 * messages are found by their `data-message-id`.
 *
 * `threadKey` is the thread shown: when the pane moves to another thread, the viewer's messages
 * there aren't a reply that just arrived. `openedAt` is the opening to follow, a new object each time.
 */
export function useFollowMessage(
  scroller: Readonly<Ref<HTMLElement | null>>,
  timeline: Readonly<Ref<TimelineItem[]>>,
  threadKey: MaybeRefOrGetter<string>,
  openedAt: Readonly<Ref<{ messageId: string | null }>>,
) {
  const { viewer } = useWorkspace()

  let following = false
  /** Where the thread was opened, or the viewer's reply once it shows up. Null is the top. */
  let followedId: string | null = null

  function messageElement(id: string | null) {
    return id ? (scroller.value?.querySelector(`[data-message-id="${CSS.escape(id)}"]`) ?? null) : null
  }

  function scrollToFollowed() {
    const pane = scroller.value
    if (!pane) return
    const target = messageElement(followedId)
    // Not `scrollIntoView`, which can also move the page behind the pane.
    pane.scrollTop = target
      ? pane.scrollTop + target.getBoundingClientRect().top - pane.getBoundingClientRect().top - PANE_PADDING
      : 0
  }

  function follow(messageId: string | null) {
    followedId = messageId
    following = true
    scrollToFollowed()
  }

  watch(
    openedAt,
    ({ messageId }) => {
      follow(messageId)
    },
    { flush: 'post', immediate: true },
  )

  const ownMessageIds = computed(() => {
    const login = viewer.value?.login
    if (!login) return []
    return timeline.value.flatMap(item =>
      item.kind === 'message' && item.event.actor?.login === login ? [item.event.id] : [],
    )
  })

  // A reply lands after the refresh that follows sending it. Messages arriving in an
  // empty timeline are a thread loading, not new.
  const threadState = computed(() => ({
    key: toValue(threadKey),
    loaded: timeline.value.length > 0,
  }))
  watch(
    [threadState, ownMessageIds],
    ([thread, ids], [previousThread, previousIds]) => {
      if (thread.key !== previousThread.key || !previousThread.loaded) return
      const added = ids.find(id => !previousIds.includes(id))
      if (added) follow(added)
    },
    { flush: 'post' },
  )

  const paneSize = new ResizeObserver(() => following && scrollToFollowed())
  watch(scroller, (pane, previous) => {
    if (previous) paneSize.unobserve(previous)
    if (pane) paneSize.observe(pane)
  })
  onUnmounted(() => paneSize.disconnect())

  /** For the pane's late-loading images. */
  function onLoad() {
    if (following) scrollToFollowed()
  }

  /** The viewer scrolled or clicked, so the pane is theirs now. */
  function stopFollowing() {
    following = false
  }

  return { onLoad, stopFollowing }
}
