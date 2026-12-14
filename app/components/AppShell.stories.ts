import preview from '../../.storybook/preview'
import {
  API,
  WEB,
  drafts,
  agents,
  fileTexts,
  findings,
  findingsSnapshot,
  prs,
  pushedStack,
  questions,
  questionsHistory,
  reviewTypes,
  rewrittenStackHistory,
  runs,
  sideBranchPr,
  snapshots,
  snapshotsWithRateLimitMerged,
  stackHistory,
  stackWithThreads,
  synced,
  thoroughReview,
  threads,
} from '../../.storybook/fixtures'
import { inFrame } from '../../.storybook/frame'
import { openStartingPointMenu } from '../../.storybook/play'
import { withWorkspace, type WorkspaceSeed } from '../../.storybook/workspace'
import type { StartingPointChoice } from '@core/domain/startingPoint'
import { stackLookKey } from '@core/views/stackReferences'
import { agentSegmentPreference, agentsPreference, reviewTypesPreference } from '~/composables/preferences/settings'
import { useAgentFindings } from '~/composables/useAgentFindings'
import { useAgentQuestions } from '~/composables/useAgentQuestions'
import { useFiles } from '~/composables/useFiles'
import { useWorkspace } from '~/composables/useWorkspace'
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

/** A merged PR's page, with the threads it had, as Activity opens it. */
export const MergedPr = meta.story({
  decorators: [
    withWorkspace({
      repos: [WEB, API],
      snapshots: snapshotsWithRateLimitMerged,
      syncStates: { [WEB]: synced(), [API]: synced() },
      selection: { kind: 'pr', prKey: prs.rateLimit.key },
      selectedThreadKey: threads.rateCode.key,
    }),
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

// One seed, so the repos are in with the stack's PRs. PRs without their repo are in no
// stack, which turns a stack page into its PR's page.
const stackSeed = {
  ...busySeed,
  snapshots: [...snapshots.filter(s => !stackKeys.has(s.pr.key)), ...stackWithThreads],
  selection: { kind: 'stack', prKey: prs.sessionBanner.key },
} satisfies WorkspaceSeed

/** Come from a PR's Files tab, which the PR's tab still says: the page lists threads all the same. */
export const StackConversation = meta.story({
  decorators: [
    withWorkspace({
      ...stackSeed,
      stackTab: 'conversation',
      selectedThreadKey: openThreadOnStack.key,
      prTab: 'files',
    }),
  ],
})

const openStore = () => useFiles().select('app/session/store.ts')

/** The stack's combined diff, each file with the places of the PRs that changed it, and #41's thread on its line. */
export const StackFiles = meta.story({
  decorators: [withWorkspace({ ...stackSeed, stackTab: 'files', history: stackHistory, setup: openStore })],
})

/** #43 rewrote the line of #41's thread, so the thread sits above the first hunk, and isn't outdated on #41. */
export const StackFilesThreadAbove = meta.story({
  decorators: [withWorkspace({ ...stackSeed, stackTab: 'files', history: rewrittenStackHistory, setup: openStore })],
})

/** #44 is also on #41's branch, so the combined diff leaves it out. */
export const StackSideBranches = meta.story({
  decorators: [
    withWorkspace({
      ...stackSeed,
      snapshots: [...stackSeed.snapshots, sideBranchPr],
      stackTab: 'files',
      history: stackHistory,
    }),
  ],
})

/** Without a checkout, there's nothing to diff the stack in. */
export const StackNoCheckout = meta.story({
  decorators: [withWorkspace({ ...stackSeed, stackTab: 'files' })],
})

/** sam's stack after jonas's push to #43, on its Conversation tab. */
const pushedStackSeed = {
  ...stackSeed,
  snapshots: [...snapshots.filter(s => !stackKeys.has(s.pr.key)), ...pushedStack.snapshots],
  history: pushedStack.history,
  seenHeads: pushedStack.seenHeads,
  stackTab: 'conversation',
} satisfies WorkspaceSeed

/** The visit arriving at the stack started, which moved its look, so Since you looked is offered. */
const arrivedAtStack = (choice: StartingPointChoice) => () => {
  useWorkspace().subjectVisit.value = { key: stackLookKey(prs.sessionBanner.key), choice, newHead: true }
}

/** sam picked Since you looked: the threads touched since, and #42's untouched one folded under the quiet line. */
export const StackSinceYouLooked = meta.story({
  decorators: [withWorkspace({ ...pushedStackSeed, setup: arrivedAtStack({ kind: 'looked' }) })],
})

/** The stack's picker: All changes, Since you looked and #43's pushes, with no Since a review rows. */
export const StackPickerOpen = meta.story({
  decorators: [withWorkspace({ ...pushedStackSeed, setup: arrivedAtStack({ kind: 'all' }) })],
  play: openStartingPointMenu,
})

/** The PR's Agent tab: its questions, with one answered on sam's thread open. */
export const AgentQuestions = meta.story({
  decorators: [
    busy,
    withWorkspace({
      selection: { kind: 'pr', prKey: prs.rateLimit.key },
      prTab: 'agent',
      questions: Object.values(questions),
      history: questionsHistory,
      files: fileTexts,
      setup: () => {
        void agentsPreference.set(agents)
        void agentSegmentPreference.set('questions')
        useAgentQuestions().selectedId.value = questions.answeredOnThread.id
      },
    }),
  ],
})

/** The PR's Agent tab on Findings, after a Thorough review, with the first finding to check open. */
export const AgentFindings = meta.story({
  decorators: [
    busy,
    withWorkspace({
      snapshots: [...snapshots.filter(snapshot => snapshot.pr.key !== prs.rateLimit.key), findingsSnapshot],
      selection: { kind: 'pr', prKey: prs.rateLimit.key },
      prTab: 'agent',
      questions: Object.values(questions),
      reviews: [thoroughReview],
      findings: Object.values(findings),
      history: questionsHistory,
      files: fileTexts,
      setup: () => {
        void agentsPreference.set(agents)
        void reviewTypesPreference.set(reviewTypes)
        useAgentFindings().selectedKey.value = 'f1'
      },
    }),
  ],
})
