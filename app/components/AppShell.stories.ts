import preview from '../../.storybook/preview'
import { API, WEB, drafts, prs, runs, snapshots, stackWithThreads, synced, threads } from '../../.storybook/fixtures'
import { inFrame } from '../../.storybook/frame'
import { withWorkspace } from '../../.storybook/workspace'
import AppShell from './AppShell.vue'

// The whole window, for reviewing layout as a whole.
const meta = preview.meta({
  component: AppShell,
  decorators: [inFrame('w-[1440px] h-[900px]')],
  parameters: { layout: 'fullscreen' },
})

const busySeed = {
  repos: [WEB, API],
  snapshots,
  drafts,
  runs,
  syncStates: { [WEB]: synced(), [API]: synced(3) },
}
const busy = withWorkspace(busySeed)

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

export const StackPrs = meta.story({
  decorators: [busy, withWorkspace({ selection: { kind: 'stack', prKey: prs.sessionBanner.key } })],
})

/** #42's thread from coderabbit, the one the header's badge shows on. */
const openThreadOnStack = stackWithThreads[1]!.threads.at(-1)!

const stackKeys = new Set(stackWithThreads.map(s => s.pr.key))

/** Come from a PR's Files tab, which the PR's tab still says: the page lists threads all the same. */
export const StackConversation = meta.story({
  decorators: [
    // One seed, so the repos are in with the stack's PRs. PRs without their repo are in no
    // stack, which turns a stack page into its PR's page.
    withWorkspace({
      ...busySeed,
      snapshots: [...snapshots.filter(s => !stackKeys.has(s.pr.key)), ...stackWithThreads],
      selection: { kind: 'stack', prKey: prs.sessionBanner.key },
      stackTab: 'conversation',
      selectedThreadKey: openThreadOnStack.key,
      prTab: 'files',
    }),
  ],
})
