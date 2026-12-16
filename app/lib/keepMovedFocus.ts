/**
 * For a dialog's or menu's `onCloseAutoFocus`. Closing hands focus back to what had it before. What was
 * picked may have moved it, such as into a title it opened for editing or a run's terminal, and then it
 * stays there: a field would take losing it for clicking away.
 */
export function keepMovedFocus(event: Event) {
  const focused = document.activeElement
  const closing = event.target
  if (!focused || focused === document.body || !(closing instanceof Element)) return
  if (!closing.contains(focused)) event.preventDefault()
}
