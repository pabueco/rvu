import preview from '../../../.storybook/preview'
import {
  API,
  WEB,
  crowdedSnapshots,
  firstSync,
  hoursAgo,
  offline,
  prs,
  revisedComments,
  revisedPlanSeed,
  snapshots,
  syncFailed,
  synced,
} from '../../../.storybook/fixtures'
import { inFrame } from '../../../.storybook/frame'
import { withWorkspace } from '../../../.storybook/workspace'
import { checkoutsPreference } from '~/composables/preferences/settings'
import AppSidebar from './AppSidebar.vue'

const webSnapshots = snapshots.filter(s => s.pr.repo === WEB)

const meta = preview.meta({
  component: AppSidebar,
  decorators: [inFrame('w-[300px] h-[760px]')],
  parameters: { layout: 'fullscreen' },
})

export const NoRepos = meta.story({})

export const OneRepo = meta.story({
  decorators: [withWorkspace({ repos: [WEB], snapshots: webSnapshots, syncStates: { [WEB]: synced() } })],
})

/** A PR in the viewer's stack open, under the stack's header. */
export const StackedPrOpen = meta.story({
  decorators: [
    withWorkspace({
      repos: [WEB],
      snapshots: webSnapshots,
      syncStates: { [WEB]: synced() },
      selection: { kind: 'pr', prKey: prs.sessionStore.key },
    }),
  ],
})

/** The stack's own page open: its header row is the selected one. */
export const StackPageOpen = meta.story({
  decorators: [
    withWorkspace({
      repos: [WEB],
      snapshots: webSnapshots,
      syncStates: { [WEB]: synced() },
      selection: { kind: 'stack', prKey: prs.sessionBanner.key },
    }),
  ],
})

export const TwoRepos = meta.story({
  decorators: [withWorkspace({ repos: [WEB, API], snapshots, syncStates: { [WEB]: synced(), [API]: synced(4) } })],
})

/** Branches in the checkout that have no PR yet. */
export const LocalBranches = meta.story({
  decorators: [
    withWorkspace({
      repos: [WEB],
      snapshots: webSnapshots,
      syncStates: { [WEB]: synced() },
      localBranches: {
        [WEB]: [
          {
            name: 'sam/try-passkeys',
            createdAt: hoursAgo(30),
            updatedAt: hoursAgo(2),
            stats: { additions: 88, deletions: 4, changedFiles: 3 },
          },
          { name: 'sam/spike-sse', createdAt: hoursAgo(80), updatedAt: hoursAgo(50), stats: null },
        ],
      },
      setup: () => void checkoutsPreference.set({ [WEB]: '/Users/sam/code/web' }),
    }),
  ],
})

export const FirstSync = meta.story({
  decorators: [
    withWorkspace({
      repos: [WEB, API],
      snapshots: webSnapshots,
      syncStates: { [WEB]: synced(), [API]: firstSync(API, 'threads', 2, 6) },
    }),
  ],
})

export const SyncFailed = meta.story({
  decorators: [
    withWorkspace({
      repos: [WEB, API],
      snapshots,
      syncStates: { [WEB]: synced(), [API]: syncFailed('GitHub answered 502 Bad Gateway.') },
    }),
  ],
})

export const Offline = meta.story({
  decorators: [withWorkspace({ repos: [WEB, API], snapshots, syncStates: { [WEB]: offline(), [API]: offline() } })],
})

const crowded = withWorkspace({
  repos: [WEB, API],
  snapshots: [...snapshots, ...crowdedSnapshots],
  syncStates: { [WEB]: synced(), [API]: synced() },
})

export const Crowded = meta.story({ decorators: [crowded] })

/** The agent revised a plan since the viewer sent their comments, so Documents has a count. */
export const DocumentChanged = meta.story({
  decorators: [
    withWorkspace({
      repos: [WEB],
      snapshots: webSnapshots,
      syncStates: { [WEB]: synced() },
      ...revisedPlanSeed,
      documentComments: [revisedComments.unsent],
    }),
  ],
})

/** Scrolled into a long section, whose heading stays at the top with its line beneath it. */
export const ScrolledIntoSection = meta.story({
  decorators: [crowded],
  play: async ({ canvasElement }) => {
    await new Promise(requestAnimationFrame)
    canvasElement.querySelector('nav .overflow-y-auto')?.scrollTo({ top: 600 })
  },
})
