import preview from '../../../.storybook/preview'
import { API, WEB, snapshots } from '../../../.storybook/fixtures'
import { withWorkspace } from '../../../.storybook/workspace'
import { checkoutsPreference } from '~/composables/preferences/settings'
import DoneStep from './DoneStep.vue'

const meta = preview.meta({
  component: DoneStep,
  args: { repos: [WEB, API] },
  decorators: [withWorkspace({ repos: [WEB, API], snapshots })],
})

export const NoCheckouts = meta.story({})

export const OneCheckout = meta.story({
  decorators: [withWorkspace({ setup: () => void checkoutsPreference.set({ [WEB]: '/Users/sam/code/web' }) })],
})

export const NothingYet = meta.story({
  decorators: [withWorkspace({ snapshots: [] })],
})
