import preview from '../../../.storybook/preview'
import {
  API,
  fileTexts,
  prFiles,
  prFilesHistory,
  prs,
  sendingComment,
  sendingCommentDraft,
  snapshots,
} from '../../../.storybook/fixtures'
import { inFrame } from '../../../.storybook/frame'
import { withWorkspace } from '../../../.storybook/workspace'
import { usePrFiles } from '~/composables/usePrFiles'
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

const picked = (path: string) => withWorkspace({ setup: () => usePrFiles().select(path) })

/** With jonas's thread on line 11. */
export const Changed = meta.story({ decorators: [picked('server/export.ts')] })
export const Added = meta.story({ decorators: [picked('server/rateLimit.ts')] })
export const Markdown = meta.story({ decorators: [picked('docs/limits.md')] })

/** The whole of export.ts, not only its hunks. */
export const WholeFile = meta.story({
  decorators: [
    withWorkspace({ setup: () => void (usePrFiles().wholeFiles.value = new Set(['server/export.ts'])) }),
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
