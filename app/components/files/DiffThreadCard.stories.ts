import preview from '../../../.storybook/preview'
import { computed, h } from 'vue'
import { diffThreadsOf } from '@core/views/diffComments'
import type { PullSnapshot } from '@core/domain/types'
import type { CompareResult } from '@core/sync/interfaces'
import {
  API,
  codeChangedByAPush,
  codeChangedByAPushCompares,
  onlyRestacked,
  onlyRestackedCompares,
  snapshots,
  threads,
} from '../../../.storybook/fixtures'
import { inFrame } from '../../../.storybook/frame'
import { withWorkspace } from '../../../.storybook/workspace'
import { useWorkspace } from '~/composables/useWorkspace'
import DiffThreadCard from './DiffThreadCard.vue'

// Its thread is the rate-limit PR's code thread as the diff derives it from the workspace, so it takes no args.
const meta = preview.meta({
  decorators: [inFrame('w-[760px] p-4')],
  render: () => ({
    setup() {
      const { snapshots, threads: views, viewer, policy } = useWorkspace()
      const thread = computed(() => {
        const snapshot = snapshots.value.get(threads.rateCode.prKey)
        if (!snapshot || !viewer.value) return null
        return diffThreadsOf(snapshot, views.value, viewer.value, policy.value.ignoredLogins).find(
          t => t.key === threads.rateCode.key,
        )
      })

      return () => thread.value && h(DiffThreadCard, { thread: thread.value, collapsed: false, hasDraft: false })
    },
  }),
})

const seeded = (snapshot: PullSnapshot, compares: Record<string, CompareResult>) =>
  withWorkspace({
    repos: [API],
    snapshots: [...snapshots.filter(s => s.pr.key !== snapshot.pr.key), snapshot],
    compares,
  })

/** The latest push that changed line 11 shows as a folded line, though a later push only restacked. */
export const CodeChangedByAPush = meta.story({
  decorators: [seeded(codeChangedByAPush, codeChangedByAPushCompares)],
})

/** Pushes that only moved the base under the comment leave the card as it is. */
export const OnlyRestacked = meta.story({ decorators: [seeded(onlyRestacked, onlyRestackedCompares)] })
