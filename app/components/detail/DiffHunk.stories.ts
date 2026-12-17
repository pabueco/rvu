import preview from '../../../.storybook/preview'
import { inFrame } from '../../../.storybook/frame'
import DiffHunk from './DiffHunk.vue'

const addedLines = Array.from({ length: 40 }, (_, i) => `+  await step(${i + 1})`)
const longHunk = [
  '@@ -8,2 +8,42 @@ export async function run() {',
  '   const start = Date.now()',
  ' ',
  ...addedLines,
].join('\n')

const removedLines = Array.from({ length: 12 }, (_, i) => `-  legacyStep(${i + 1})`)
const removedHunk = ['@@ -8,13 +8,1 @@ export function run() {', '   const start = Date.now()', ...removedLines].join(
  '\n',
)

const meta = preview.meta({
  component: DiffHunk,
  decorators: [inFrame('w-[900px] p-4')],
  args: { path: 'src/run.ts', hunk: longHunk },
})

/** A comment on more lines than usually show, which all stay in view. */
export const LongRange = meta.story({ args: { range: { side: 'new', start: 30, end: 49 } } })

export const ShortRange = meta.story({ args: { range: { side: 'new', start: 48, end: 49 } } })

/** The comment covers every line, so there is nothing more to show. */
export const WholeHunk = meta.story({ args: { range: { side: 'new', start: 8, end: 49 } } })

export const RemovedLines = meta.story({
  args: { hunk: removedHunk, range: { side: 'old', start: 11, end: 20 } },
})
