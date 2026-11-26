const windowFocused = ref(false)
let listening = false

/** Whether the window has the focus. All callers share one ref, and the listeners are added once. */
export function useWindowFocus(): Readonly<Ref<boolean>> {
  if (!listening) {
    listening = true
    windowFocused.value = document.hasFocus()
    window.addEventListener('focus', () => (windowFocused.value = true))
    window.addEventListener('blur', () => (windowFocused.value = false))
  }
  return readonly(windowFocused)
}
