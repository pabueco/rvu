import preview from '../../../.storybook/preview'
import { userEvent, within } from 'storybook/test'
import { API, WEB, activityLocal, activitySnapshots, linus } from '../../../.storybook/fixtures'
import { inFrame } from '../../../.storybook/frame'
import { withWorkspace } from '../../../.storybook/workspace'
import { usePreferences } from '~/composables/usePreferences'
import PeopleSelect from './PeopleSelect.vue'

// The Activity page's People menu, open, over the Activity fixture's days.
const meta = preview.meta({
  component: PeopleSelect,
  decorators: [
    inFrame('w-[320px] h-[480px] p-4'),
    withWorkspace({
      repos: [WEB, API],
      snapshots: activitySnapshots,
      local: activityLocal,
      selection: { kind: 'activity' },
    }),
  ],
  parameters: { layout: 'fullscreen' },
  play: async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByLabelText('People'))
  },
})

/** Nothing picked: you, then everyone who did something, then the groups, each with what they did. */
export const Everyone = meta.story({})

export const PickedBots = meta.story({
  decorators: [withWorkspace({ setup: () => void usePreferences().setActivityPeople({ kind: 'bots' }) })],
})

/** linus did nothing in the days shown, so he's listed with 0 to keep the pick in view. */
export const PickedPersonNotInRange = meta.story({
  decorators: [
    withWorkspace({
      setup: () => void usePreferences().setActivityPeople({ kind: 'person', login: linus.login }),
    }),
  ],
})
