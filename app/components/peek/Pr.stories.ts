import preview from '../../../.storybook/preview'
import { API, hoursAgo, snapshotOf, snapshots, teamStack, uiKitSnapshot, WEB } from '../../../.storybook/fixtures'
import { inFrame } from '../../../.storybook/frame'
import { withWorkspace } from '../../../.storybook/workspace'
import Pr from './Pr.vue'

const meta = preview.meta({
  component: Pr,
  decorators: [
    inFrame('w-[28rem] text-sm'),
    withWorkspace({ repos: [WEB, API], snapshots: [...snapshots, ...teamStack] }),
  ],
})

export const YourMove = meta.story({ args: { snapshot: snapshotOf.settingsLayout } })
export const ChecksFailing = meta.story({ args: { snapshot: snapshotOf.rateLimit } })
export const Conflicts = meta.story({ args: { snapshot: snapshotOf.longTitle } })

export const Merged = meta.story({
  args: {
    snapshot: {
      ...snapshotOf.sessionStore,
      pr: { ...snapshotOf.sessionStore.pr, status: 'closed', merged: true, closedAt: hoursAgo(1) },
    },
  },
})

/** Loaded for the popover only, so there's nowhere in rvu to open it. */
export const NotInRvu = meta.story({ args: { snapshot: uiKitSnapshot } })
