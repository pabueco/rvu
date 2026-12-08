import preview from '../../.storybook/preview'
import { API, WEB, actions, prs, snapshots } from '../../.storybook/fixtures'
import { withWorkspace } from '../../.storybook/workspace'
import { actionsPreference } from '~/composables/preferences/settings'
import { useAppDialogs } from '~/composables/useAppDialogs'
import CommandBar from './CommandBar.vue'

const meta = preview.meta({
  component: CommandBar,
  decorators: [
    withWorkspace({
      repos: [WEB, API],
      snapshots,
      setup: () => {
        void actionsPreference.set(actions)
        useAppDialogs().commandBarOpen.value = true
      },
    }),
  ],
  parameters: { layout: 'fullscreen' },
})

export const InInbox = meta.story({})

/** With a PR open, its own commands come first. */
export const OnAPr = meta.story({
  decorators: [withWorkspace({ selection: { kind: 'pr', prKey: prs.rateLimit.key } })],
})

/** On a stack page, the stack's commands, worded for the stack. */
export const OnAStackPage = meta.story({
  decorators: [withWorkspace({ selection: { kind: 'stack', prKey: prs.sessionBanner.key } })],
})
