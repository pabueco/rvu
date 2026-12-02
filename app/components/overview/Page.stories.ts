import preview from '../../../.storybook/preview'
import { API, WEB, crowdedSnapshots, snapshots, synced, worktrees } from '../../../.storybook/fixtures'
import { inFrame } from '../../../.storybook/frame'
import { withWorkspace } from '../../../.storybook/workspace'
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

export const CheckedOut = meta.story({ decorators: [withWorkspace({ worktrees })] })
