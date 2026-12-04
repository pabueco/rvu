import { userEvent, within } from 'storybook/test'
import preview from '../../../.storybook/preview'
import { comment } from '@core/testing/builders'
import type { PullSnapshot } from '@core/domain/types'
import type { CompareResult } from '@core/sync/interfaces'
import {
  API,
  WEB,
  anna,
  approvingDraft,
  codeChangedByAPush,
  codeChangedByAPushCompares,
  drafts,
  minutesAgo,
  onlyRestackedCompares,
  outdatedByARestack,
  prs,
  sam,
  sendingDraft,
  sendingReply,
  sendingReview,
  sendingReviewDraft,
  snapshotOf,
  snapshots,
  threads,
} from '../../../.storybook/fixtures'
import { inFrame } from '../../../.storybook/frame'
import { withWorkspace } from '../../../.storybook/workspace'
import ThreadDetail from './ThreadDetail.vue'

const meta = preview.meta({
  component: ThreadDetail,
  decorators: [inFrame('w-[900px] h-[760px]'), withWorkspace({ repos: [WEB, API], snapshots })],
  parameters: { layout: 'fullscreen' },
})

const opened = (prKey: string, threadKey: string) =>
  withWorkspace({ selection: { kind: 'pr', prKey }, selectedThreadKey: threadKey })

export const Conversation = meta.story({ decorators: [opened(prs.rateLimit.key, threads.rateMain.key)] })

export const CodeThread = meta.story({ decorators: [opened(prs.settingsLayout.key, threads.settingsCode.key)] })

export const WithDraft = meta.story({
  decorators: [withWorkspace({ drafts }), opened(prs.settingsLayout.key, threads.settingsCode.key)],
})

/** Writing a review of the PR from its main thread, with a verdict picked. */
export const Reviewing = meta.story({
  decorators: [withWorkspace({ drafts: [approvingDraft] }), opened(prs.rateLimit.key, threads.rateMain.key)],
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

const withPushes = (snapshot: PullSnapshot, compares: Record<string, CompareResult>) =>
  withWorkspace({ snapshots: [...snapshots.filter(s => s.pr.key !== snapshot.pr.key), snapshot], compares })

/** Each push marker says what it did under the comment, and the one that rewrote line 11 shows how. */
export const CodeChangedByAPush = meta.story({
  decorators: [
    withPushes(codeChangedByAPush, codeChangedByAPushCompares),
    opened(prs.rateLimit.key, threads.rateCode.key),
  ],
})

/** GitHub marks the thread outdated, but its only push restacked, so the note says the code didn’t change. */
export const OutdatedByARestack = meta.story({
  decorators: [withPushes(outdatedByARestack, onlyRestackedCompares), opened(prs.rateLimit.key, threads.rateCode.key)],
})

/** The same thread with its state badge hovered: Addressed? says a restack outdated it. */
export const OutdatedByARestackReason = meta.story({
  decorators: [withPushes(outdatedByARestack, onlyRestackedCompares), opened(prs.rateLimit.key, threads.rateCode.key)],
  play: async ({ canvasElement }) => {
    await userEvent.hover(await within(canvasElement).findByText('Addressed?'))
  },
})

export const NothingOpen = meta.story({ decorators: [withWorkspace({ selection: { kind: 'folder', id: 'inbox' } })] })
