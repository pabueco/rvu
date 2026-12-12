import preview from '../../../.storybook/preview'
import { API, changedRegion, fileTexts, prs, questionsHistory, unchangedRegion } from '../../../.storybook/fixtures'
import { inFrame } from '../../../.storybook/frame'
import { withWorkspace } from '../../../.storybook/workspace'
import Snippet from './Snippet.vue'

const { baseOid, headOid } = prs.rateLimit

const meta = preview.meta({
  component: Snippet,
  decorators: [inFrame('w-[560px] p-4'), withWorkspace({ repos: [API], files: fileTexts, history: questionsHistory })],
  args: { repo: API, base: baseOid, head: headOid, region: changedRegion },
})

export const Changed = meta.story()

export const NotChanged = meta.story({ args: { region: unchangedRegion } })
