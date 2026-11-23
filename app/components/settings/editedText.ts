/**
 * A text setting being edited. It saves when the field is left or Enter is pressed, and
 * when the pane goes away, since closing Settings with Esc or × doesn't leave the field
 * first. Unchanged or invalid text isn't saved.
 */
export function useEditedText(
  current: () => string,
  save: (text: string) => unknown,
  isValid: (text: string) => boolean = () => true,
) {
  const text = ref(current())
  // Changed elsewhere, such as by a switch for part of the same value.
  watch(current, value => {
    text.value = value
  })

  function commit() {
    if (text.value === current() || !isValid(text.value)) return
    void save(text.value)
  }

  onBeforeUnmount(commit)
  return { text, commit }
}
