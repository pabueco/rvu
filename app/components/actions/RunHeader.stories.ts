import type { ItemRef } from '@core/actions/items'
import preview from '../../../.storybook/preview'
import {
  API,
  actions,
  agents,
  checkouts,
  minutesAgo,
  prs,
  runs,
  session,
  snapshots,
} from '../../../.storybook/fixtures'
import { inFrame } from '../../../.storybook/frame'
import { withWorkspace } from '../../../.storybook/workspace'
import { actionsPreference, agentsPreference, checkoutsPreference } from '~/composables/preferences/settings'
import { useWorktrees } from '~/composables/useWorktrees'
import RunHeader from './RunHeader.vue'

const items: ItemRef[] = ['T1', 'T2', 'T3'].map(key => ({ kind: 'comment', key }))
const ended = { status: 'succeeded', at: minutesAgo(1) } as const

const meta = preview.meta({
  component: RunHeader,
  args: { now: Date.now() },
  decorators: [
    inFrame('w-[420px]'),
    withWorkspace({
      repos: [API],
      snapshots,
      setup: () => {
        void actionsPreference.set(actions)
        void agentsPreference.set(agents)
      },
    }),
  ],
  parameters: { layout: 'fullscreen' },
})

export const Command = meta.story({ args: { run: runs[0]! } })

export const PromptWithItems = meta.story({
  args: { run: { ...session, items, note: 'Keep the public API as it is.' } },
})

/** A question's session, which has no action to run again. */
export const InRvusCopy = meta.story({
  args: {
    run: {
      ...session,
      actionId: 'session',
      actionName: 'Question · limiter.ts:42',
      folder: `/Users/sam/Library/Application Support/rvu/worktrees/${API}/${prs.rateLimit.number}`,
    },
  },
  decorators: [
    withWorkspace({
      setup: () => {
        void checkoutsPreference.set(checkouts)
        // Reading the repo's worktrees finds out where rvu keeps its own.
        void useWorktrees().refresh(API)
      },
    }),
  ],
})

/** Ended, so it offers Continue beside Run again. */
export const Continuable = meta.story({
  args: { run: { ...session, folder: checkouts[API], items, end: ended } },
})
