import preview from '../../../.storybook/preview'
import { userEvent, within } from 'storybook/test'
import { API, WEB, prs, snapshots, teamStack } from '../../../.storybook/fixtures'
import { inFrame } from '../../../.storybook/frame'
import { withWorkspace } from '../../../.storybook/workspace'
import { useWorkspace } from '~/composables/useWorkspace'
import PageHeader from './PageHeader.vue'

const stackKeys = [prs.sessionBanner.key, prs.refreshTokens.key, prs.sessionStore.key]

// The stack page's header: its bar, facts, name, chips and tabs.
const meta = preview.meta({
  component: PageHeader,
  decorators: [
    inFrame('w-[1100px]'),
    withWorkspace({
      repos: [WEB, API],
      snapshots,
      selection: { kind: 'stack', prKey: prs.sessionBanner.key },
      setup: () => {
        useWorkspace().savedStackNames.value = {
          [prs.sessionBanner.repo]: [{ name: 'Session handling', prKeys: stackKeys, by: 'you' }],
        }
      },
    }),
  ],
  parameters: { layout: 'fullscreen' },
})

export const Named = meta.story({})

export const Renaming = meta.story({
  play: async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByLabelText('Rename the stack'))
  },
})

/** Every PR is a chore with the typecheck label, said once at the end of the facts. */
export const OnEveryPr = meta.story({
  decorators: [
    withWorkspace({
      snapshots: [...snapshots, ...teamStack],
      selection: { kind: 'stack', prKey: teamStack[2]!.pr.key },
    }),
  ],
})
