import { checkoutCommand, prWebUrl } from '@core/domain/prLinks'
import { useAttempt } from './useAttempt'
import { useCopy } from './useCopy'
import { useWorkspace } from './useWorkspace'
import { services } from './workspace/services'

/** Copying and refreshing the stack the stack page shows, for its ⋯ menu. */
export function useStackCommands() {
  const { selectedStack, providerOf } = useWorkspace()
  const copy = useCopy()
  const attempt = useAttempt()

  const members = () => selectedStack.value?.members.map(m => m.pr) ?? []

  /** One per line, bottom first, the order they merge in. */
  async function copyLinks() {
    const links = members()
      .reverse()
      .map(pr => prWebUrl(pr, providerOf(pr.repo)))
    await copy(links.join('\n'), 'links to the PRs')
  }

  /** The top PR's branch, as checking it out gets the whole stack. */
  async function copyCheckout() {
    const top = members()[0]
    if (top) await copy(checkoutCommand(top, providerOf(top.repo)), 'checkout command')
  }

  async function refresh() {
    const { engine } = services()
    await attempt(() => Promise.all(members().map(pr => engine.refresh(pr.key))))
  }

  return { copyLinks, copyCheckout, refresh }
}
