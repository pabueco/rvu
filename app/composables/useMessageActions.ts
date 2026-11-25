import type { ConvEvent, ReactionContent, ReactorLists } from '@core/domain/types'
import { errorText } from '~/errorText'
import { services } from './useWorkspace'

/** By message and its counts, so a new reaction asks again and a thread opened again doesn't. */
const reactorLists = new Map<string, Promise<ReactorLists>>()

/** Null if it couldn't be loaded, which is left for the next look to retry. */
function reactorsOf(event: ConvEvent): Promise<ReactorLists | null> {
  const id = event.remote?.id
  if (!id) return Promise.resolve(null)
  const key = `${id}|${(event.reactions ?? []).map(r => `${r.content}:${r.count}`).join()}`
  let lists = reactorLists.get(key)
  if (!lists) {
    lists = services().host.reactors(id)
    reactorLists.set(key, lists)
  }
  return lists.catch(() => {
    reactorLists.delete(key)
    return null
  })
}

/** Changing a message on the host. Each returns whether it worked, and reports it if not. */
export function useMessageActions() {
  const toast = useToast()

  async function attempt(action: () => Promise<void>): Promise<boolean> {
    try {
      await action()
      return true
    } catch (e) {
      toast.add({ title: errorText(e), color: 'error' })
      return false
    }
  }

  /** The host's rendering of the text comes with this, and a failure only delays it to the next poll. */
  const refresh = (event: ConvEvent) =>
    services()
      .engine.refresh(event.prKey)
      .catch(() => null)

  return {
    reactorsOf,
    react: (event: ConvEvent, content: ReactionContent) =>
      attempt(async () => {
        const { host, engine } = services()
        const on = !event.reactions?.some(r => r.content === content && r.viewerReacted)
        const reactions = await host.setReaction(event.remote!.id, content, on)
        await engine.applyReactions(event.prKey, event.id, reactions)
      }),
    edit: (event: ConvEvent, body: string) =>
      attempt(async () => {
        await services().host.editMessage(event.remote!, body)
        await refresh(event)
      }),
    remove: (event: ConvEvent) =>
      attempt(async () => {
        await services().host.deleteMessage(event.remote!)
        await refresh(event)
      }),
  }
}
