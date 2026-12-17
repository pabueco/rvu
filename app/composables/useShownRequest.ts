import type { Ref } from 'vue'

/** What a dialog's request asks, kept while the dialog animates closed, after the request is gone. */
export function useShownRequest<T extends object>(request: Readonly<Ref<T | null>>) {
  const shown = shallowRef<T | null>(null)
  watch(
    request,
    value => {
      if (value) shown.value = value
    },
    { immediate: true },
  )

  return shown
}
