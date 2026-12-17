import preview from '../../../.storybook/preview'
import {
  API,
  changedLines,
  fileTexts,
  longLines,
  longLinesTexts,
  prs,
  questionsHistory,
  unchangedLines,
} from '../../../.storybook/fixtures'
import { inFrame } from '../../../.storybook/frame'
import { withWorkspace } from '../../../.storybook/workspace'
import Snippet from './Snippet.vue'

const { baseOid, headOid } = prs.rateLimit

const meta = preview.meta({
  component: Snippet,
  decorators: [
    inFrame('w-[560px] p-4'),
    withWorkspace({ repos: [API], files: { ...fileTexts, ...longLinesTexts }, history: questionsHistory }),
  ],
  args: { repo: API, base: baseOid, head: headOid, lines: changedLines },
})

export const Changed = meta.story()

export const Unchanged = meta.story({ args: { lines: unchangedLines } })

/** More lines than it draws at once. */
export const Long = meta.story({ args: { lines: longLines } })

/** The agent named lines past the file's end. */
export const NotAvailable = meta.story({ args: { lines: { ...changedLines, start: 400, end: 410 } } })
