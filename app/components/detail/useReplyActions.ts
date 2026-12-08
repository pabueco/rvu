import { canReview as canReviewPr } from '@core/domain/roles'
import type { ThreadView } from '@core/domain/threadView'
import { REVIEW_VERDICTS } from '~/lib/badges'
import type { SendAction } from './sendAction'

/**
 * The ways a thread's reply can be sent, up to two: the first on Cmd+Enter and the second
 * on Cmd+Shift+Enter. On your own PR a reply can wait for your push. On a PR you review,
 * a code-thread reply can start a review instead, as on GitHub. `ready` says whether the
 * text can go as it is; `canSend` adds that the thread's reply isn't being sent already.
 * Sending shows at once and doesn't wait for GitHub, which reports a failure as a toast.
 */
export function useReplyActions(view: () => ThreadView, options: { ready: () => boolean }) {
  const { snapshots, viewer } = useWorkspace()
  const { drafts, sendThreadDraft, queueThreadDraft } = useDrafts()
  const attempt = useAttempt()

  /** By the thread's own PR, which a stack page's Files tab doesn't have on screen. */
  const canReview = computed(() => canReviewPr(view().pr, viewer.value))

  const draft = computed(() => drafts.value.get(view().thread.key) ?? null)
  const isQueued = computed(() => draft.value?.status === 'queued')
  const verdict = computed(() => REVIEW_VERDICTS.find(v => v.value === draft.value?.review) ?? null)

  /** While a review is pending, GitHub puts every reply on code into it, so there's no other way to send. */
  const joinsReview = computed(
    () => view().thread.kind === 'code' && (snapshots.value.get(view().pr.key)?.pendingReview ?? null) !== null,
  )

  const canSend = computed(() => options.ready() && draft.value?.status !== 'sending')

  const send = () => {
    if (canSend.value) void attempt(() => sendThreadDraft(view()))
  }

  const queue = () => {
    if (canSend.value) void attempt(() => queueThreadDraft(view()))
  }

  const addToReview = () => {
    if (canSend.value) void attempt(() => sendThreadDraft(view(), 'review'))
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
    if (!canReview.value) {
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

  return { canReview, canSend, isQueued, joinsReview, primary, secondary }
}
