import type { ConvEvent, ReactionContent } from '@core/domain/types'
import { services } from './useWorkspace'

/** Changing a message on the host. Each returns whether it worked, and reports it if not. */
export function useMessageActions() {
  const toast = useToast()

  async function attempt(action: () => Promise<void>): Promise<boolean> {
    try {
      await action()
      return true
    }
    catch (e) {
      toast.add({ title: e instanceof Error ? e.message : String(e), color: 'error' })
      return false
    }
  }

  /** The host's rendering of the text comes with this, and a failure only delays it to the next poll. */
  const refresh = (event: ConvEvent) => services().engine.refresh(event.prKey).catch(() => null)

  return {
    react: (event: ConvEvent, content: ReactionContent) => attempt(async () => {
      const { host, engine } = services()
      const on = !event.reactions?.some(r => r.content === content && r.viewerReacted)
      const reactions = await host.setReaction(event.remote!.id, content, on)
      await engine.applyReactions(event.prKey, event.id, reactions)
    }),
    edit: (event: ConvEvent, body: string) => attempt(async () => {
      await services().host.editMessage(event.remote!, body)
      await refresh(event)
    }),
    remove: (event: ConvEvent) => attempt(async () => {
      await services().host.deleteMessage(event.remote!)
      await refresh(event)
    }),
  }
}
