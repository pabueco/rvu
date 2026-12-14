/** Inserts `"$NAME"` where the field's cursor is, quoted so a value with spaces stays one word. */
export function insertAtCursor(
  field: HTMLTextAreaElement | null,
  value: string,
  variable: string,
): { value: string; cursor: number } {
  const text = `"$${variable}"`
  const start = field?.selectionStart ?? value.length
  const end = field?.selectionEnd ?? value.length

  return { value: value.slice(0, start) + text + value.slice(end), cursor: start + text.length }
}
