import { nextTick } from 'vue'

/**
 * The thread, diff, document or Agent item beside a list. It's marked `data-arrow-scroll`,
 * and focusing it lets the browser scroll it with the arrow keys, Space and Page Up/Down.
 * Which side the user is on is where focus is, so a click counts the same as a key.
 */
const PANE = '[data-arrow-scroll]'

export function inContentPane(): boolean {
  return Boolean(document.activeElement?.closest(PANE))
}

/** The first pane in the page is the main one: the agent's panel beside a thread comes after it. */
export function enterContentPane() {
  if (inContentPane()) return
  document.querySelector<HTMLElement>(PANE)?.focus()
}

export function leaveContentPane() {
  const focused = document.activeElement
  if (focused instanceof HTMLElement && focused.closest(PANE)) focused.blur()
}

/** Moving the list from inside the content keeps the user there, also when the move rebuilt the pane. */
export async function keepContentFocus(move: () => void) {
  const wasIn = inContentPane()
  move()
  if (!wasIn) return

  await nextTick()
  enterContentPane()
}
