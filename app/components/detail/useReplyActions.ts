import type { ThreadView } from '@core/domain/threadView'
import { REVIEW_VERDICTS } from '~/lib/badges'
import type { SendAction } from './sendAction'

/**
 * The ways a thread's reply can be sent, up to two: the first on Cmd+Enter and the second
 * on Cmd+Shift+Enter. On your own PR a reply can wait for your push. On a PR you review,
 * a code-thread reply can start a review instead, as on GitHub. `ready` says whether the
 * text can go as it is; `canSend` adds that nothing is being sent already.
 */
export function useReplyActions(view: () => ThreadView, options: { ready: () => boolean }) {
  const { snapshots } = useWorkspace()
  const { drafts, sendThreadDraft, queueThreadDraft } = useDrafts()
  const commands = usePrCommands()
  const { busy, error: actionError, run } = useBusy<'send' | 'queue' | 'review'>()

  const draft = computed(() => drafts.value.get(view().thread.key) ?? null)
  const isQueued = computed(() => draft.value?.status === 'queued')
  const verdict = computed(() => REVIEW_VERDICTS.find(v => v.value === draft.value?.review) ?? null)

  /** While a review is pending, GitHub puts every reply on code into it, so there's no other way to send. */
  const joinsReview = computed(
    () => view().thread.kind === 'code' && (snapshots.value.get(view().pr.key)?.pendingReview ?? null) !== null,
  )

  const canSend = computed(() => options.ready() && !busy.value)

  const send = () => {
    if (!canSend.value) return
    return run('send', async () => {
      await sendThreadDraft(view())
    })
  }

  const queue = () => {
    if (!canSend.value) return
    return run('queue', () => queueThreadDraft(view()))
  }

  const addToReview = () => {
    if (!canSend.value) return
    return run('review', async () => {
      await sendThreadDraft(view(), 'review')
    })
  }

  const replyActions = computed<[SendAction, SendAction | null]>(() => {
    if (joinsReview.value) {
      return [
        {
          id: 'review',
          label: 'Add to review',
          tooltip: 'Add to your pending review. Nobody sees it until you submit the review.',
          run: addToReview,
        },
        null,
      ]
    }
    const sendNow: SendAction = { id: 'send', label: verdict.value?.send ?? 'Send now', tooltip: 'Send now', run: send }
    if (!commands.canReview.value) {
      if (isQueued.value) return [sendNow, null]
      return [
        sendNow,
        {
          id: 'queue',
          label: 'Send after push',
          tooltip: 'Send after the next push. Use {commit} to link the new commit.',
          run: queue,
        },
      ]
    }
    if (view().thread.kind !== 'code') return [sendNow, null]
    return [
      sendNow,
      {
        id: 'review',
        label: 'Start review',
        tooltip: 'Start a review with this reply. Nobody sees it until you submit the review.',
        run: addToReview,
      },
    ]
  })
  const primary = computed(() => replyActions.value[0])
  const secondary = computed(() => replyActions.value[1])

  return { busy, actionError, canSend, isQueued, joinsReview, primary, secondary }
}
