/**
 * Whether nothing takes a drag or drop: whatever does has prevented the default by now, and
 * text fields insert what's dropped.
 */
export function isStrayDrop(event: Event) {
  return !event.defaultPrevented && !isOverTextField(event)
}

/**
 * Keeps the webview from opening a dropped file or link in place of the app.
 *
 * Has to run on both `dragover` and `drop`: without the first, the webview never sends the second.
 */
export function refuseStrayDrop(event: Event) {
  if (isStrayDrop(event)) event.preventDefault()
}

function isOverTextField(event: Event) {
  // The innermost element, since the diffs' shadow DOM hides it from `event.target`.
  const [target] = event.composedPath()
  return target instanceof Element && target.matches(':read-write')
}
