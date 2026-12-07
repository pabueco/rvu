import preview from '../../.storybook/preview'
import { API, WEB, drafts, prs, runs, snapshots, synced, threads } from '../../.storybook/fixtures'
import { inFrame } from '../../.storybook/frame'
import { withWorkspace } from '../../.storybook/workspace'
import AppShell from './AppShell.vue'

// The whole window, for reviewing layout as a whole.
const meta = preview.meta({
  component: AppShell,
  decorators: [inFrame('w-[1440px] h-[900px]')],
  parameters: { layout: 'fullscreen' },
})

const busy = withWorkspace({
  repos: [WEB, API],
  snapshots,
  drafts,
  runs,
  syncStates: { [WEB]: synced(), [API]: synced(3) },
})

export const FirstRun = meta.story({ decorators: [withWorkspace({ onboarding: true })] })

export const BusyInbox = meta.story({
  decorators: [busy, withWorkspace({ selectedThreadKey: threads.settingsCode.key })],
})

export const PrOpen = meta.story({
  decorators: [
    busy,
    withWorkspace({ selection: { kind: 'pr', prKey: prs.rateLimit.key }, selectedThreadKey: threads.rateCode.key }),
  ],
})

// Cards, the timeline and the reply box keep to the chosen width, centered. Without runs, the pane is wider than it.
export const NarrowContent = meta.story({
  decorators: [
    withWorkspace({
      repos: [WEB, API],
      snapshots,
      syncStates: { [WEB]: synced(), [API]: synced(3) },
      selection: { kind: 'pr', prKey: prs.rateLimit.key },
      selectedThreadKey: threads.rateMain.key,
      setup: () => void usePreferences().setContentMaxWidth(500),
    }),
  ],
})

export const Overview = meta.story({ decorators: [busy, withWorkspace({ selection: { kind: 'overview' } })] })
