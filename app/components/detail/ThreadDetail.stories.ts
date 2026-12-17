import { userEvent, within } from 'storybook/test'
import preview from '../../../.storybook/preview'
import { comment } from '@core/testing/builders'
import type { PullSnapshot } from '@core/domain/types'
import {
  API,
  WEB,
  agents,
  anna,
  approvingDraft,
  botReviewThread,
  botThreadsSnapshot,
  codeChangedByAPush,
  codeChangedByAPushHistory,
  drafts,
  fileTexts,
  findings,
  judgedReview,
  minutesAgo,
  onlyRestackedHistory,
  outdatedByARestack,
  pendingThread,
  prs,
  questions,
  questionsHistory,
  rabbitLimitThread,
  rabbitThread,
  rateLimitWithBotReview,
  rateLimitWithCode,
  reviewInProgress,
  reworkedWithoutAnswer,
  sam,
  sendingDraft,
  sendingReply,
  sendingReview,
  sendingReviewDraft,
  snapshotOf,
  snapshots,
  threads,
  unsureReview,
  viewer,
} from '../../../.storybook/fixtures'
import { inFrame } from '../../../.storybook/frame'
import type { StoryHistory } from '../../../.storybook/platform/tauri'
import { withWorkspace } from '../../../.storybook/workspace'
import { useAgentQuestions } from '~/composables/useAgentQuestions'
import { agentsPreference } from '~/composables/preferences/settings'
import { usePrSummary } from '~/composables/usePrSummary'
import { useStartingPoint } from '~/composables/useStartingPoint'
import ThreadDetail from './ThreadDetail.vue'

const meta = preview.meta({
  component: ThreadDetail,
  decorators: [inFrame('w-[900px] h-[760px]'), withWorkspace({ repos: [WEB, API], snapshots })],
  parameters: { layout: 'fullscreen' },
})

const opened = (prKey: string, threadKey: string) =>
  withWorkspace({ selection: { kind: 'pr', prKey }, selectedThreadKey: threadKey })

export const Conversation = meta.story({ decorators: [opened(prs.rateLimit.key, threads.rateMain.key)] })

/** A comment of the review in progress, which has no reply box. */
export const PendingThread = meta.story({
  decorators: [withWorkspace({ snapshots: [reviewInProgress] }), opened(prs.rateLimit.key, pendingThread.key)],
})

/** A bot's review, which the main conversation folds, is open on its own. */
export const BotReview = meta.story({
  decorators: [withWorkspace({ snapshots: [rateLimitWithBotReview] }), opened(prs.rateLimit.key, botReviewThread.key)],
})

export const CodeThread = meta.story({ decorators: [opened(prs.settingsLayout.key, threads.settingsCode.key)] })

export const WithDraft = meta.story({
  decorators: [withWorkspace({ drafts }), opened(prs.settingsLayout.key, threads.settingsCode.key)],
})

/** Writing a review of the PR from its main thread, with a verdict picked. */
export const Reviewing = meta.story({
  decorators: [withWorkspace({ drafts: [approvingDraft] }), opened(prs.rateLimit.key, threads.rateMain.key)],
})

/** jonas answers with code, which shows in the code theme instead of GitHub's colors. */
export const CodeInAReply = meta.story({
  decorators: [
    withWorkspace({ snapshots: [...snapshots.filter(s => s.pr.key !== rateLimitWithCode.pr.key), rateLimitWithCode] }),
    opened(prs.rateLimit.key, threads.rateCode.key),
  ],
})

/** The reply shows at once, marked as sending, and its reply box is locked until GitHub has it. */
export const ReplySending = meta.story({
  decorators: [
    withWorkspace({
      snapshots: [...snapshots.filter(s => s.pr.key !== sendingReply.pr.key), sendingReply],
      drafts: [sendingDraft],
    }),
    opened(prs.rateLimit.key, threads.rateCode.key),
  ],
})

/** The review shows at once in the conversation, and the main thread's box waits until GitHub has it. */
export const ReviewSending = meta.story({
  decorators: [
    withWorkspace({
      snapshots: [...snapshots.filter(s => s.pr.key !== sendingReview.pr.key), sendingReview],
      drafts: [sendingReviewDraft],
    }),
    opened(prs.rateLimit.key, threads.rateMain.key),
  ],
})

const back = (i: number) => (i % 2 === 0 ? anna : sam)
const longThread = {
  ...snapshotOf.settingsLayout,
  events: [
    ...snapshotOf.settingsLayout.events,
    ...Array.from({ length: 14 }, (_, i) => ({
      ...comment(threads.settingsCode.key, prs.settingsLayout.key, back(i), minutesAgo(11 - i * 0.5), ''),
      body: `Round ${String(i + 1)}: one more pass over the spacing in the sidebar column.`,
      bodyHtml: `<p>Round ${String(i + 1)}: one more pass over the spacing in the sidebar column.</p>`,
    })),
  ],
}

export const LongThread = meta.story({
  decorators: [
    withWorkspace({ snapshots: [...snapshots.filter(s => s.pr.key !== longThread.pr.key), longThread] }),
    opened(prs.settingsLayout.key, threads.settingsCode.key),
  ],
})

const withPushes = (snapshot: PullSnapshot, history: StoryHistory) =>
  withWorkspace({ snapshots: [...snapshots.filter(s => s.pr.key !== snapshot.pr.key), snapshot], history })

/** Each push marker says what it did under the comment, and the one that rewrote line 11 shows how. */
export const CodeChangedByAPush = meta.story({
  decorators: [
    withPushes(codeChangedByAPush, codeChangedByAPushHistory),
    opened(prs.rateLimit.key, threads.rateCode.key),
  ],
})

/** GitHub marks the thread outdated, but its only push restacked, so the note says the code didn’t change. */
export const OutdatedByARestack = meta.story({
  decorators: [withPushes(outdatedByARestack, onlyRestackedHistory), opened(prs.rateLimit.key, threads.rateCode.key)],
})

/** The same thread with its state badge hovered: Addressed? says a restack outdated it. */
export const OutdatedByARestackReason = meta.story({
  decorators: [withPushes(outdatedByARestack, onlyRestackedHistory), opened(prs.rateLimit.key, threads.rateCode.key)],
  play: async ({ canvasElement }) => {
    await userEvent.hover(await within(canvasElement).findByText('Addressed?'))
  },
})

/** Since sam's review, a line marks where what came since begins: after sam's question, before the push that reworked its line. */
export const SinceYourReviewLine = meta.story({
  decorators: [
    withWorkspace({
      snapshots: [reworkedWithoutAnswer.snapshot],
      history: reworkedWithoutAnswer.history,
      seenHeads: reworkedWithoutAnswer.seenHeads,
      setup: () => {
        useStartingPoint().pick({ kind: 'review', login: viewer.login })
        // The tab row compares the PR, which isn't in this frame.
        usePrSummary()
      },
    }),
    opened(prs.rateLimit.key, threads.rateCode.key),
  ],
})

/** sam's thread on the limit, which the viewer asked the agent about, and its answer. */
const askedTheAgent = withWorkspace({
  history: questionsHistory,
  files: fileTexts,
  questions: [questions.answeredOnThread],
  setup: () => void agentsPreference.set(agents),
})

const agentPanelOpen = withWorkspace({
  setup: () =>
    useAgentQuestions().openPanel({ kind: 'thread', prKey: prs.rateLimit.key, threadKey: threads.rateCode.key }),
})

/** The dashed line under the messages, with the start of the answer. */
export const AskedTheAgent = meta.story({
  decorators: [askedTheAgent, opened(prs.rateLimit.key, threads.rateCode.key)],
})

export const AgentPanelOpen = meta.story({
  decorators: [askedTheAgent, agentPanelOpen, opened(prs.rateLimit.key, threads.rateCode.key)],
})

/** The panel on a thread not asked about yet, in a repo without a checkout: the agent has nowhere to run. */
export const AskWithoutCheckout = meta.story({
  decorators: [
    withWorkspace({ setup: () => void agentsPreference.set(agents) }),
    agentPanelOpen,
    opened(prs.rateLimit.key, threads.rateCode.key),
  ],
})

/** The panel on a thread not asked about yet, with no agent set up to answer. */
export const AskWithoutAgent = meta.story({
  decorators: [
    withWorkspace({ history: questionsHistory, files: fileTexts }),
    agentPanelOpen,
    opened(prs.rateLimit.key, threads.rateCode.key),
  ],
})

/** coderabbit's threads on the rate-limit PR, after a Thorough review that agrees with one and judges the other. */
const reviewedBotThreads = (review = judgedReview) =>
  withWorkspace({
    snapshots: [...snapshots.filter(s => s.pr.key !== botThreadsSnapshot.pr.key), botThreadsSnapshot],
    history: questionsHistory,
    files: fileTexts,
    reviews: [review],
    findings: Object.values(findings),
    setup: () => void agentsPreference.set(agents),
  })

/** A finding repeats coderabbit's comment, so its thread says the review agrees. */
export const ReviewAgrees = meta.story({
  decorators: [reviewedBotThreads(), opened(prs.rateLimit.key, rabbitThread.key)],
})

/** The review's verdict on coderabbit's comment, as a line under it. */
export const ReviewDoesntHold = meta.story({
  decorators: [reviewedBotThreads(), opened(prs.rateLimit.key, rabbitLimitThread.key)],
})

/** The review couldn’t tell whether coderabbit's comment holds, and says what would. */
export const ReviewCantTell = meta.story({
  decorators: [reviewedBotThreads(unsureReview), opened(prs.rateLimit.key, rabbitLimitThread.key)],
})

/** The verdict's line opens the panel, with the reason, its code and Use in a reply above the question. */
export const VerdictBeside = meta.story({
  decorators: [
    reviewedBotThreads(),
    withWorkspace({
      setup: () =>
        useAgentQuestions().openPanel({ kind: 'thread', prKey: prs.rateLimit.key, threadKey: rabbitLimitThread.key }),
    }),
    opened(prs.rateLimit.key, rabbitLimitThread.key),
  ],
})

export const NothingOpen = meta.story({ decorators: [withWorkspace({ selection: { kind: 'folder', id: 'inbox' } })] })
