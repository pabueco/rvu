import preview from '../../../.storybook/preview'
import { computed, h } from 'vue'
import { diffThreadsOf } from '@core/views/diffComments'
import type { PullSnapshot } from '@core/domain/types'
import {
  API,
  codeChangedByAPush,
  codeChangedByAPushHistory,
  items,
  onlyRestacked,
  onlyRestackedHistory,
  pendingThread,
  reports,
  reviewInProgress,
  snapshots,
  threads,
} from '../../../.storybook/fixtures'
import { inFrame } from '../../../.storybook/frame'
import type { StoryHistory } from '../../../.storybook/platform/tauri'
import { withWorkspace } from '../../../.storybook/workspace'
import { useWorkspace } from '~/composables/useWorkspace'
import DiffThreadCard from './DiffThreadCard.vue'

/** A thread of the rate-limit PR as the diff derives it from the workspace. */
const cardOf = (threadKey: string) => ({
  setup() {
    const { snapshots, threads: views, policy } = useWorkspace()
    const thread = computed(() => {
      const snapshot = snapshots.value.get(threads.rateCode.prKey)
      if (!snapshot) return null
      return diffThreadsOf(snapshot, views.value, policy.value.ignoredLogins).find(t => t.key === threadKey)
    })

    return () => thread.value && h(DiffThreadCard, { thread: thread.value, collapsed: false, hasDraft: false })
  },
})

// The card comes from the workspace, so it takes no args.
const meta = preview.meta({
  decorators: [inFrame('w-[760px] p-4')],
  render: () => cardOf(threads.rateCode.key),
})

const seeded = (snapshot: PullSnapshot, history?: StoryHistory) =>
  withWorkspace({
    repos: [API],
    snapshots: [...snapshots.filter(s => s.pr.key !== snapshot.pr.key), snapshot],
    history,
  })

/** The latest push that changed line 11 shows as a folded line, though a later push only restacked. */
export const CodeChangedByAPush = meta.story({
  decorators: [seeded(codeChangedByAPush, codeChangedByAPushHistory)],
})

/** Pushes that only moved the base under the comment leave the card as it is. */
export const OnlyRestacked = meta.story({ decorators: [seeded(onlyRestacked, onlyRestackedHistory)] })

/** A comment in the viewer's unsubmitted review: theirs to edit or delete, and nobody's to answer yet. */
export const Pending = meta.story({
  decorators: [seeded(reviewInProgress)],
  render: () => cardOf(pendingThread.key),
})

/** What agents reported on the comment, one of them answered. */
export const ItemsUnderAThread = meta.story({
  decorators: [
    withWorkspace({
      repos: [API],
      snapshots,
      reports: Object.values(reports),
      items: [items.onComment, items.answeredComment],
    }),
  ],
})
