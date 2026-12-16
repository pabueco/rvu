import preview from '../../../.storybook/preview'
import { asksPermission, runs, session } from '../../../.storybook/fixtures'
import { withWorkspace } from '../../../.storybook/workspace'
import RunCard from './RunCard.vue'

const [succeeded, failed, running] = runs

const meta = preview.meta({ component: RunCard, args: { now: Date.now(), selected: false } })

export const Succeeded = meta.story({ args: { run: succeeded! } })
export const Failed = meta.story({ args: { run: failed! } })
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

export const Selected = meta.story({ args: { run: failed!, selected: true } })
