import type { ActionRun } from '@core/actions/run'
import preview from '../../../.storybook/preview'
import { API, actions, agents, checkouts, minutesAgo, runs, session, snapshots } from '../../../.storybook/fixtures'
import { inFrame } from '../../../.storybook/frame'
import { withWorkspace } from '../../../.storybook/workspace'
import { actionsPreference, agentsPreference } from '~/composables/preferences/settings'
import { useActionRuns } from '~/composables/useActionRuns'
import RunDetail from './RunDetail.vue'

const endedSession: ActionRun = {
  ...session,
  folder: checkouts[API],
  note: 'Be quick',
  end: { status: 'succeeded', at: minutesAgo(1) },
}

// The terminal below the header attaches to a live process, so it stays empty.
const meta = preview.meta({
  component: RunDetail,
  decorators: [
    inFrame('w-[760px] h-[300px]'),
    withWorkspace({
      repos: [API],
      snapshots,
      runs: [endedSession, ...runs],
      selection: { kind: 'folder', id: 'actions' },
      setup: () => {
        void actionsPreference.set(actions)
        void agentsPreference.set(agents)
      },
    }),
  ],
  parameters: { layout: 'fullscreen' },
})

const selecting = (runId: string) => ({
  decorators: [withWorkspace({ setup: () => void (useActionRuns().selectedRunId.value = runId) })],
})

export const Command = meta.story(selecting(runs[0]!.id))

/** An agent's command isn't shown: what it got came in variables. */
export const Prompt = meta.story(selecting(session.id))
