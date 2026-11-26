import { errorText } from '~/lib/errorText'

/** What an action is busy with, and the error it ended in, for buttons that show a spinner and a message. */
export function useBusy<K extends string>() {
  const busy = ref<K | null>(null)
  const error = ref<string | null>(null)

  async function run(what: K, action: () => Promise<void>) {
    busy.value = what
    error.value = null
    try {
      await action()
    } catch (e) {
      error.value = errorText(e)
    } finally {
      busy.value = null
    }
  }

  return { busy, error, run }
}
