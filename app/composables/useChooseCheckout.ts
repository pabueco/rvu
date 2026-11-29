import { chooseFolder } from '~/platform/tauri'

/** Picking a repo's local checkout in the system's folder picker. */
export function useChooseCheckout() {
  const { checkouts } = usePreferences()
  const { setCheckout } = useWorkspace()
  const attempt = useAttempt()

  /** Leaves the checkout as it is when the picker is cancelled. A failure shows as a toast. */
  async function chooseCheckout(repo: string) {
    await attempt(async () => {
      const folder = await chooseFolder(checkouts.value[repo] ?? null)
      if (folder) await setCheckout(repo, folder)
    })
  }

  return { chooseCheckout }
}
