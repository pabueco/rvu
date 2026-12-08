import { checkoutCommand, localCheckoutCommand, prWebUrl } from '@core/domain/prLinks'
import { useAttempt } from './useAttempt'
import { useCopy } from './useCopy'
import { useStackNames } from './useStackNames'
import { useWorkspace } from './useWorkspace'
import { services } from './workspace/services'

const nameEditRequests = ref(0)
/** Counts the requests to rename the stack, which its header's title field watches. */
export const nameEditRequest = readonly(nameEditRequests)

/** What the stack page offers for the stack it shows: its ⋯ menu, its name and its keys. */
export function useStackCommands() {
  const { selectedStack, providerOf } = useWorkspace()
  const { regenerateStackName } = useStackNames()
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

  async function copyLocalCheckout() {
    const top = members()[0]
    if (top) await copy(localCheckoutCommand(top, providerOf(top.repo)), 'local checkout command')
  }

  async function regenerateName() {
    const stack = selectedStack.value
    if (stack) await attempt(() => regenerateStackName(stack))
  }

  async function refresh() {
    const { engine } = services()
    await attempt(() => Promise.all(members().map(pr => engine.refresh(pr.key))))
  }

  return {
    copyLinks,
    copyCheckout,
    copyLocalCheckout,
    copyName: () => copy(selectedStack.value?.title, 'stack name'),
    editName: () => nameEditRequests.value++,
    regenerateName,
    refresh,
  }
}
