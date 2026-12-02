import preview from '../../../.storybook/preview'
import { API, WEB, checkouts, snapshots, worktrees } from '../../../.storybook/fixtures'
import { inFrame } from '../../../.storybook/frame'
import { withWorkspace } from '../../../.storybook/workspace'
import { checkoutsPreference } from '~/composables/preferences/settings'
import Page from './Page.vue'

const meta = preview.meta({
  component: Page,
  decorators: [
    inFrame('w-[1100px] h-[600px]'),
    withWorkspace({
      repos: [WEB, API],
      snapshots,
      selection: { kind: 'worktrees' },
      setup: () => void checkoutsPreference.set(checkouts),
    }),
  ],
  parameters: { layout: 'fullscreen' },
})

export const FourWorktrees = meta.story({ decorators: [withWorkspace({ worktrees })] })

export const NoWorktrees = meta.story({})

export const NoCheckouts = meta.story({
  decorators: [withWorkspace({ setup: () => void checkoutsPreference.set({}) })],
})
