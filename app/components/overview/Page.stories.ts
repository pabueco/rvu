import preview from '../../../.storybook/preview'
import { collapseKeys } from '@core/views/collapseKeys'
import { API, WEB, crowdedSnapshots, prs, snapshots, synced, teamStack, worktrees } from '../../../.storybook/fixtures'
import { inFrame } from '../../../.storybook/frame'
import { withWorkspace } from '../../../.storybook/workspace'
import { useCollapsed } from '~/composables/useCollapsed'
import { usePrSelection } from '~/composables/usePrSelection'
import Page from './Page.vue'

const meta = preview.meta({
  component: Page,
  decorators: [
    inFrame('w-[1100px] h-[760px]'),
    withWorkspace({
      repos: [WEB, API],
      snapshots,
      syncStates: { [WEB]: synced(), [API]: synced() },
      selection: { kind: 'overview' },
    }),
  ],
  parameters: { layout: 'fullscreen' },
})

export const Busy = meta.story({})

export const Empty = meta.story({ decorators: [withWorkspace({ snapshots: [] })] })

export const Crowded = meta.story({ decorators: [withWorkspace({ snapshots: [...snapshots, ...crowdedSnapshots] })] })

/**
 * A stack of the viewer's on a colleague's PR, open: a ready PR waiting on the one below,
 * conflicts, failing checks, and both thread counts. A stack's key is its bottom PR's.
 */
export const TeamStackOpen = meta.story({
  decorators: [
    withWorkspace({
      snapshots: [...snapshots, ...teamStack],
      setup: () => useCollapsed().setCollapsed([collapseKeys.overviewStack(teamStack[0]!.pr.key)], false),
    }),
  ],
})

export const CheckedOut = meta.story({ decorators: [withWorkspace({ worktrees })] })

/** PRs of two repos picked, so reviewers and labels, which belong to a repo, can't be picked. */
export const PickingAcrossRepos = meta.story({
  decorators: [
    withWorkspace({
      setup: () => {
        const { setSelecting, selectOnly } = usePrSelection()
        setSelecting(true)
        selectOnly([prs.sessionStore.key, prs.rateLimit.key])
      },
    }),
  ],
})
