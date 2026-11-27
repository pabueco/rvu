/**
 * Whether a key press belongs to text being composed, such as with a Japanese keyboard.
 * WebKit sends the key that commits a composition after `compositionend`, with `isComposing`
 * already false, so its `keyCode` of 229 is what tells. That's the deprecated field, and
 * still the only one that does.
 */
export function isComposing(event: { isComposing: boolean; keyCode: number }): boolean {
  return event.isComposing || event.keyCode === 229
}
