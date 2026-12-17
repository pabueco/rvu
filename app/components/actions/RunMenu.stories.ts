import { commandAction, promptAction } from '@core/testing/builders'
import { userEvent, within } from 'storybook/test'
import preview from '../../../.storybook/preview'
import {
  API,
  actions,
  agentWithoutTerminal,
  agents,
  botThreadsSnapshot,
  checkouts,
  items,
  prs,
  reports,
  runs,
} from '../../../.storybook/fixtures'
import { withWorkspace } from '../../../.storybook/workspace'
import { actionsPreference, agentsPreference, checkoutsPreference } from '~/composables/preferences/settings'
import RunMenu from './RunMenu.vue'

/** The menu opens outside the story's own element. */
const page = within(document.body)

async function openMenu({ canvasElement }: { canvasElement: HTMLElement }) {
  await userEvent.click(await within(canvasElement).findByRole('button', { name: 'Run' }))
}

// The rate-limit PR: open comments by the viewer and coderabbit, an item agreed with, three to decide, and two that only inform.
const meta = preview.meta({
  component: RunMenu,
  args: { pr: prs.rateLimit },
  decorators: [
    // The menu hangs from the button's right edge.
    () => ({ template: '<div class="flex justify-end p-4"><story /></div>' }),
    withWorkspace({
      repos: [API],
      snapshots: [botThreadsSnapshot],
      reports: Object.values(reports),
      items: Object.values(items),
      setup: () => {
        void agentsPreference.set(agents)
        void checkoutsPreference.set(checkouts)
        void actionsPreference.set(actions.map(action => ({ ...action, repos: null })))
      },
    }),
  ],
  parameters: { layout: 'fullscreen' },
  play: openMenu,
})

/** The dev server is going. */
export const Actions = meta.story({ decorators: [withWorkspace({ runs: [runs[2]!] })] })

/** Test doesn't use the note, so it waits until that's empty. */
export const WithNote = meta.story({
  play: async context => {
    await openMenu(context)
    await userEvent.type(
      await page.findByPlaceholderText('Add a note…'),
      'Keep the public API as it is, and answer in the thread where you disagree.',
    )
  },
})

/** What needs you and what you agreed with is ticked. */
export const PickingItems = meta.story({
  play: async context => {
    await openMenu(context)
    await userEvent.click(await page.findByRole('button', { name: /for Address comments$/ }))
  },
})

/** The items that only inform stay out of the list until something is typed. */
export const SearchingInformation = meta.story({
  play: async context => {
    await openMenu(context)
    await userEvent.click(await page.findByRole('button', { name: /for Address comments$/ }))
    await userEvent.type(await page.findByPlaceholderText('Search comments and items…'), 'bucket')
  },
})

/** Long names are cut off, and many actions scroll. */
export const ManyActions = meta.story({
  decorators: [
    withWorkspace({
      setup: () =>
        void actionsPreference.set([
          promptAction({ name: 'Address the comments and items, then run the checks and write a summary' }),
          ...Array.from({ length: 16 }, (_, index) =>
            commandAction({ id: `test-${index}`, name: `Test package ${index + 1}` }),
          ),
        ]),
    }),
  ],
})

export const NoActions = meta.story({
  decorators: [withWorkspace({ setup: () => void actionsPreference.set([]) })],
})

export const NoCheckout = meta.story({
  decorators: [withWorkspace({ setup: () => void checkoutsPreference.set({}) })],
})

/** A prompt whose agent can't start in a terminal says so. */
export const AgentWithoutTerminal = meta.story({
  decorators: [withWorkspace({ setup: () => void agentsPreference.set([agentWithoutTerminal]) })],
})
