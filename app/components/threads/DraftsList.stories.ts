import preview from '../../../.storybook/preview'
import { API, WEB, drafts, snapshots } from '../../../.storybook/fixtures'
import { inFrame } from '../../../.storybook/frame'
import { withWorkspace } from '../../../.storybook/workspace'
import DraftsList from './DraftsList.vue'

const meta = preview.meta({
  component: DraftsList,
  decorators: [inFrame('w-[380px] h-[600px]'), withWorkspace({ repos: [WEB, API], snapshots })],
  parameters: { layout: 'fullscreen' },
})

export const HeldQueuedAndFailed = meta.story({ decorators: [withWorkspace({ drafts })] })

export const NoDrafts = meta.story({})
