import { userEvent, within } from 'storybook/test'
import preview from '../../.storybook/preview'
import { API, WEB, actions, agentWithoutTerminal, prs, snapshots } from '../../.storybook/fixtures'
import { withWorkspace } from '../../.storybook/workspace'
import { actionsPreference, agentsPreference, checkoutsPreference } from '~/composables/preferences/settings'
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

/** The PR's actions. A prompt whose agent can't start in a terminal says so. */
export const RunningAnAction = meta.story({
  decorators: [
    withWorkspace({
      selection: { kind: 'pr', prKey: prs.rateLimit.key },
      setup: () => {
        void agentsPreference.set([agentWithoutTerminal])
        void checkoutsPreference.set({ [WEB]: '/Users/sam/code/web', [API]: '/Users/sam/code/api' })
      },
    }),
  ],
  // The bar opens outside the story's own element.
  play: async () => {
    await userEvent.type(await within(document.body).findByPlaceholderText('Search PRs, people, commands…'), 'run:')
  },
})
