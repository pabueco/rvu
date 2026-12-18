import preview from '../../../.storybook/preview'
import type { PullSnapshot } from '@core/domain/types'
import {
  API,
  agents,
  exportMerge,
  itemChat,
  items,
  fileTexts,
  longFileFixture,
  parentPushMissing,
  prFiles,
  prFilesHistory,
  prs,
  questions,
  questionsHistory,
  reports,
  reviewedFiles,
  reviewedThenPushed,
  sendingComment,
  sendingCommentDraft,
  snapshots,
  threads,
  writingCommentDraft,
  viewer,
  type SummaryFixture,
} from '../../../.storybook/fixtures'
import { inFrame } from '../../../.storybook/frame'
import { withWorkspace } from '../../../.storybook/workspace'
import { agentsPreference, codeDisplayPreference } from '~/composables/preferences/settings'
import { useAgentQuestions } from '~/composables/useAgentQuestions'
import { useFiles } from '~/composables/useFiles'
import { useStartingPoint } from '~/composables/useStartingPoint'
import { DEFAULT_CODE_DISPLAY } from '~/lib/codeDisplay'
import FileDiff from './FileDiff.vue'

const meta = preview.meta({
  component: FileDiff,
  decorators: [
    inFrame('w-[1000px] h-[760px]'),
    withWorkspace({
      repos: [API],
      snapshots,
      selection: { kind: 'pr', prKey: prs.rateLimit.key },
      prTab: 'files',
      prFiles,
      files: fileTexts,
      history: prFilesHistory,
    }),
  ],
  parameters: { layout: 'fullscreen' },
})

const LONG_COMMENT =
  'What happens to a request over the limit? A 429 with Retry-After would let clients wait exactly as long as they have to, instead of guessing and trying again too early.'

/** The PR with its code thread resolved, which starts with `body`. */
const withThreadResolved = (s: PullSnapshot, body: string): PullSnapshot => ({
  ...s,
  threads: s.threads.map(t => (t.key === threads.rateCode.key ? { ...t, isResolved: true } : t)),
  events: s.events.map(e => (e.threadKey === threads.rateCode.key ? { ...e, body } : e)),
})

const picked = (path: string) => withWorkspace({ setup: () => useFiles().select(path) })

/** With jonas's thread on line 11. */
export const Changed = meta.story({ decorators: [picked('server/export.ts')] })
export const Added = meta.story({ decorators: [picked('server/rateLimit.ts')] })
export const Markdown = meta.story({ decorators: [picked('docs/limits.md')] })

/** The whole of export.ts, not only its hunks. */
export const WholeFile = meta.story({
  decorators: [
    withWorkspace({ setup: () => void (useFiles().wholeFiles.value = new Set(['server/export.ts'])) }),
    picked('server/export.ts'),
  ],
})

/** Unchanged lines hidden before, between and after five hunks, shown 20 at a time. */
export const HiddenLinesBetweenHunks = meta.story({
  decorators: [
    withWorkspace({ prFiles: longFileFixture.prFiles, files: longFileFixture.files }),
    picked(longFileFixture.path),
  ],
})

/** A resolved thread between the lines, folded to its one-line summary. The columns stay equal, however long it is. */
export const FoldedInlineThread = meta.story({
  decorators: [
    withWorkspace({
      snapshots: snapshots.map(s => (s.pr.key === prs.rateLimit.key ? withThreadResolved(s, LONG_COMMENT) : s)),
      setup: () => void codeDisplayPreference.set({ ...DEFAULT_CODE_DISPLAY, layout: 'split', comments: 'inline' }),
    }),
    picked('server/export.ts'),
  ],
})

/** A comment on line 13, shown at once as sending. */
export const CommentSending = meta.story({
  decorators: [
    withWorkspace({
      snapshots: [...snapshots.filter(s => s.pr.key !== sendingComment.pr.key), sendingComment],
      drafts: [sendingCommentDraft],
    }),
    picked('server/export.ts'),
  ],
})

/** A comment being written on lines 9–12, which Ask agent would send to the agent instead. */
export const WritingAComment = meta.story({
  decorators: [
    withWorkspace({ drafts: [writingCommentDraft], setup: () => void agentsPreference.set(agents) }),
    picked('server/export.ts'),
  ],
})

/** A question on line 5, answered, open beside the file. */
export const AgentPanelOnLines = meta.story({
  decorators: [
    withWorkspace({
      history: questionsHistory,
      questions: [questions.answeredOnLines],
      setup: () => {
        void agentsPreference.set(agents)
        useAgentQuestions().openPanel({
          prKey: prs.rateLimit.key,
          conversationId: questions.answeredOnLines.id,
        })
      },
    }),
    picked('server/export.ts'),
  ],
})

/** What agents reported at the file's lines, with jonas's thread among it: at their lines or beside the code. */
const withItems = (comments: 'inline' | 'beside') => [
  withWorkspace({
    reports: Object.values(reports),
    items: Object.values(items),
    setup: () => void codeDisplayPreference.set({ ...DEFAULT_CODE_DISPLAY, comments }),
  }),
  picked('server/export.ts'),
]

export const ItemsBetweenLines = meta.story({ decorators: withItems('inline') })
export const ItemsBeside = meta.story({ decorators: withItems('beside') })

/** The chat about the item on lines 16–19, as the Agent tab has it, open beside the file. */
export const AskingAboutAnItem = meta.story({
  decorators: [
    withWorkspace({
      history: questionsHistory,
      questions: [itemChat],
      setup: () => {
        void agentsPreference.set(agents)
        useAgentQuestions().openPanel({
          prKey: prs.rateLimit.key,
          subject: { kind: 'item', itemKey: items.cutOff.key },
        })
      },
    }),
    ...withItems('inline'),
  ],
})

/** The PR sam reviewed on s1, which jonas pushed to since, on its Files tab since that review, with `path` picked. */
const sinceReview = ({ snapshot, history, seenHeads }: SummaryFixture, path: string) => [
  withWorkspace({
    snapshots: [snapshot],
    history,
    seenHeads,
    selection: { kind: 'pr', prKey: snapshot.pr.key },
    prFiles: { ...prFiles, headOid: snapshot.pr.headOid },
    files: reviewedFiles,
    // Both belong to the visit and the head this seed starts.
    setup: () => {
      useStartingPoint().pick({ kind: 'review', login: viewer.login })
      useFiles().select(path)
    },
  }),
]

/** Only the line s3 reworded since sam's review, with jonas's thread at it. */
export const SinceYourReview = meta.story({ decorators: sinceReview(reviewedThenPushed, 'server/export.ts') })

/** With what agents reported at s3: the items on other lines than the reworded one are counted in a note. */
export const ItemsSinceYourReview = meta.story({
  decorators: [
    withWorkspace({
      reports: Object.values(reports),
      items: Object.values(items).map(item => ({ ...item, code: item.code && { ...item.code, head: 's3' } })),
    }),
    ...sinceReview(reviewedThenPushed, 'server/export.ts'),
  ],
})

/** The pushes since left the test as sam reviewed it, so its whole change shows, saying so. */
export const UnchangedSinceYourReview = meta.story({
  decorators: sinceReview(reviewedThenPushed, 'server/export.test.ts'),
})

/** s1's changes didn't apply cleanly onto the new base, so this is s1 against s3, base changes and all. */
export const BaseChangesMayShow = meta.story({
  decorators: sinceReview(
    {
      ...reviewedThenPushed,
      history: { ...reviewedThenPushed.history, merges: { [exportMerge]: { text: '', conflicts: 1 } } },
    },
    'server/export.ts',
  ),
})

/** s1 sits on a parent push GitHub left off the timeline, so the whole change shows, saying why. */
export const CantTellSinceReview = meta.story({ decorators: sinceReview(parentPushMissing, 'server/export.ts') })

/** The comparison is still out. */
export const ComparingSince = meta.story({
  decorators: sinceReview(
    {
      ...reviewedThenPushed,
      history: {
        ...reviewedThenPushed.history,
        diffs: { ...reviewedThenPushed.history.diffs, [`${prs.rateLimit.baseOid}..s3`]: 'pending' },
      },
    },
    'server/export.ts',
  ),
})
