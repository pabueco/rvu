import preview from '../../../.storybook/preview'
import { API, WEB, snapshots } from '../../../.storybook/fixtures'
import { withWorkspace } from '../../../.storybook/workspace'
import DoneStep from './DoneStep.vue'

const meta = preview.meta({
  component: DoneStep,
  decorators: [withWorkspace({ repos: [WEB, API], snapshots })],
})

export const NothingYet = meta.story({
  decorators: [withWorkspace({ snapshots: [] })],
})
