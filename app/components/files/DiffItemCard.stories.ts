import preview from '../../../.storybook/preview'
import {
  API,
  fileTexts,
  items,
  pendingThread,
  prs,
  questionsHistory,
  reports,
  reviewInProgress,
  snapshots,
} from '../../../.storybook/fixtures'
import { inFrame } from '../../../.storybook/frame'
import { withWorkspace } from '../../../.storybook/workspace'
import DiffItemCard from './DiffItemCard.vue'

const meta = preview.meta({
  component: DiffItemCard,
  decorators: [
    inFrame('w-[760px] p-4'),
    withWorkspace({
      repos: [API],
      snapshots,
      selection: { kind: 'pr', prKey: prs.rateLimit.key },
      prTab: 'files',
      reports: Object.values(reports),
      items: Object.values(items),
      history: questionsHistory,
      files: fileTexts,
    }),
  ],
  args: { item: items.anonymous, collapsed: false },
})

export const NeedsYou = meta.story()

/** Nothing to decide, so no badge. */
export const Informs = meta.story({ args: { item: items.bucket } })

/** Opened again after the answer, for the note. */
export const Agreed = meta.story({ args: { item: items.agreed } })
export const AgreedFolded = meta.story({ args: { item: items.agreed, collapsed: true } })

/** With what the agent says it did, above the user's own note. */
export const DoneByAgent = meta.story({ args: { item: items.doneByAgent } })

/** Another agent checked it and says it doesn't hold. */
export const CheckerDisagrees = meta.story({ args: { item: items.checkerDisagrees } })

export const ManyReferences = meta.story({ args: { item: items.cutOff } })

/** It's about a comment of the user's own review, which takes no reply before it's submitted. */
export const OnPendingComment = meta.story({
  args: { item: { ...items.onComment, references: [{ kind: 'comment', threadKey: pendingThread.key }] } },
  decorators: [withWorkspace({ snapshots: [reviewInProgress] })],
})

/** In the narrowest comment column, where the answers are only icons. */
export const Narrow = meta.story({ args: { item: items.cutOff }, decorators: [inFrame('w-[300px]')] })
