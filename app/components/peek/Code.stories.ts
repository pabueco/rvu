import preview from '../../../.storybook/preview'
import { API, exportLines, fileTexts, WEB } from '../../../.storybook/fixtures'
import { inFrame } from '../../../.storybook/frame'
import { withWorkspace } from '../../../.storybook/workspace'
import Code from './Code.vue'

const meta = preview.meta({
  component: Code,
  decorators: [inFrame('w-[36rem] text-sm'), withWorkspace({ repos: [WEB, API] })],
  args: { target: exportLines, text: fileTexts[`${exportLines.sha}:${exportLines.path}`]! },
})

export const SeveralLines = meta.story()
export const ManyLines = meta.story({ args: { target: { ...exportLines, lines: { start: 1, end: 40 } } } })
export const NoCheckout = meta.story({ args: { text: null } })
