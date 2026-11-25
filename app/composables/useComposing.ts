/**
 * Whether the viewer is using a composer that's one line at rest: from opening it until they
 * click, tab or press Escape out of it. Clicks in its menus, which open outside it, count as in.
 * The caller keeps it open while it holds text.
 */
export function useComposing(box: Ref<HTMLElement | null>) {
  const composing = ref(false)

  const outside = (target: EventTarget | null) =>
    target instanceof Element && !box.value?.contains(target) && !target.closest('[role="menu"]')

  // WebKit doesn't focus a clicked button, so a click on the composer's own tools blurs the
  // editor towards nothing. Only a click or focus that lands somewhere else closes it.
  function onPointerDown(event: PointerEvent) {
    if (outside(event.target)) composing.value = false
  }
  function onFocusOut(event: FocusEvent) {
    if (outside(event.relatedTarget)) composing.value = false
  }
  function onEscape() {
    composing.value = false
  }

  watch(composing, on => {
    if (on) document.addEventListener('pointerdown', onPointerDown, true)
    else document.removeEventListener('pointerdown', onPointerDown, true)
  })
  onBeforeUnmount(() => document.removeEventListener('pointerdown', onPointerDown, true))

  return { composing, onFocusOut, onEscape }
}
