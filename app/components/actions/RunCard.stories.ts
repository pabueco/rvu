import { fireEvent, within } from 'storybook/test'
import preview from '../../../.storybook/preview'
import {
  API,
  actions,
  agents,
  asksPermission,
  checkouts,
  minutesAgo,
  runs,
  session,
} from '../../../.storybook/fixtures'
import { withWorkspace } from '../../../.storybook/workspace'
import { actionsPreference, agentsPreference } from '~/composables/preferences/settings'
import RunCard from './RunCard.vue'

const [succeeded, failed, running] = runs

const meta = preview.meta({ component: RunCard, args: { now: Date.now(), selected: false } })

export const Succeeded = meta.story({ args: { run: succeeded! } })
export const Failed = meta.story({ args: { run: failed! } })

/** A prompt in the background that exited fine, but said nothing. */
export const WithoutReport = meta.story({
  args: {
    run: { ...failed!, actionName: 'Review', end: { status: 'failed', at: minutesAgo(4), exitCode: 0, error: null } },
  },
})

export const Running = meta.story({ args: { run: running! } })

/** A session that waits for the viewer, who hasn't looked yet. */
export const NeedsYou = meta.story({
  args: { run: session },
  decorators: [withWorkspace({ runStates: { [session.id]: asksPermission }, runNews: [session.id] })],
})

/** A session with nothing to do, whose last turn was seen. */
export const Idle = meta.story({
  args: { run: session },
  decorators: [withWorkspace({ runStates: { [session.id]: { phase: 'idle', message: null } } })],
})

const cutOffAt = minutesAgo(90)

/** A session that quitting rvu stopped. It's no news, and can go on. */
export const Interrupted = meta.story({
  args: { run: { ...session, end: { status: 'interrupted', at: cutOffAt }, readAt: cutOffAt } },
})

export const Selected = meta.story({ args: { run: failed!, selected: true } })

/** An ended session, with its menu open: it can go on, or start over. */
export const Continuable = meta.story({
  args: { run: { ...session, folder: checkouts[API], end: { status: 'succeeded', at: minutesAgo(1) } } },
  decorators: [
    withWorkspace({
      setup: () => {
        void actionsPreference.set(actions)
        void agentsPreference.set(agents)
      },
    }),
  ],
  play: async ({ canvasElement }) => {
    await fireEvent.contextMenu(within(canvasElement).getByText(session.actionName), { clientX: 160, clientY: 30 })
  },
})
