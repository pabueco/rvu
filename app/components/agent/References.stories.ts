import preview from '../../../.storybook/preview'
import {
  changedLines,
  fileTexts,
  items,
  prs,
  questionsHistory,
  reports,
  snapshots,
  threads,
  API,
} from '../../../.storybook/fixtures'
import { inFrame } from '../../../.storybook/frame'
import { withWorkspace } from '../../../.storybook/workspace'
import References from './References.vue'

const { key, baseOid, headOid } = prs.rateLimit

const meta = preview.meta({
  component: References,
  decorators: [
    inFrame('w-[560px] p-4'),
    withWorkspace({
      repos: [API],
      snapshots,
      reports: Object.values(reports),
      items: Object.values(items),
      files: fileTexts,
      history: questionsHistory,
    }),
  ],
  args: { prKey: key, code: { base: baseOid, head: headOid }, references: [] },
})

/** One of each: lines, a file, a comment and an item. */
export const AllKinds = meta.story({
  args: {
    references: [
      { kind: 'lines', ...changedLines },
      { kind: 'file', path: 'server/rateLimit.ts' },
      { kind: 'comment', threadKey: threads.rateCode.key },
      { kind: 'item', itemKey: 'i2' },
    ],
  },
})

/** Lines that aren't in the file, and a comment and an item that were deleted. */
export const Gone = meta.story({
  args: {
    references: [
      { kind: 'lines', ...changedLines, start: 400, end: 410 },
      { kind: 'comment', threadKey: `${key}:t:gone` },
      { kind: 'item', itemKey: 'gone' },
    ],
  },
})
