import type { ConvEvent, ReactionContent, ReactorLists } from '@core/domain/types'
import { withoutMessage, withReaction } from '@core/domain/unconfirmed'
import { services } from './workspace/services'
import { sendChange } from './workspace/unconfirmed'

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

/** Changing a message on the host. Each shows at once, and a refusal comes back with a toast. */
export function useMessageActions() {
  return {
    reactorsOf,
    react: (event: ConvEvent, content: ReactionContent) => {
      const on = !event.reactions?.some(r => r.content === content && r.viewerReacted)
      const { host } = services()

      void sendChange({
        prKey: event.prKey,
        apply: snapshot => withReaction(snapshot, event.id, content, on),
        send: async () => {
          await host.setReaction(event.remote!.id, content, on)
        },
        failureTitle: message => `Couldn’t react: ${message}`,
      })
    },
    remove: (event: ConvEvent) => {
      const { host } = services()

      void sendChange({
        prKey: event.prKey,
        apply: snapshot => withoutMessage(snapshot, event.id),
        send: () => host.deleteMessage(event.remote!),
        failureTitle: message => `Couldn’t delete the comment: ${message}`,
      })
    },
  }
}
