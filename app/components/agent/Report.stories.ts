import preview from '../../../.storybook/preview'
import { finishedRun } from '@core/testing/builders'
import {
  API,
  actions,
  agents,
  fileTexts,
  items,
  minutesAgo,
  prs,
  questionsHistory,
  reports,
  snapshots,
} from '../../../.storybook/fixtures'
import { inFrame } from '../../../.storybook/frame'
import { withWorkspace } from '../../../.storybook/workspace'
import { actionsPreference, agentsPreference } from '~/composables/preferences/settings'
import Report from './Report.vue'

const { review } = reports

const meta = preview.meta({
  component: Report,
  decorators: [
    inFrame('w-[900px] h-[600px]'),
    withWorkspace({
      repos: [API],
      snapshots,
      selection: { kind: 'pr', prKey: prs.rateLimit.key },
      prTab: 'agent',
      reports: [review],
      items: Object.values(items).filter(item => item.reportKey === review.key),
      history: questionsHistory,
      files: fileTexts,
      setup: () => {
        void agentsPreference.set(agents)
        void actionsPreference.set(actions)
      },
    }),
  ],
  parameters: { layout: 'fullscreen' },
  args: { report: review },
})

const action = actions.find(({ does }) => does === 'prompt')!

const run = finishedRun(review.runId, minutesAgo(14), {
  prKey: prs.rateLimit.key,
  prTitle: prs.rateLimit.title,
  actionId: action.id,
  actionName: review.actionName,
  agent: review.agent,
  end: { status: 'succeeded', at: minutesAgo(12) },
})

export const Done = meta.story({ decorators: [withWorkspace({ runs: [run] })] })

/** The session that made it still runs in a terminal. */
export const SessionOpen = meta.story({
  decorators: [withWorkspace({ runs: [{ ...run, mode: 'terminal', end: null }] })],
})

/** The prompt in the background that made it goes on, so there's no session to show or continue yet. */
export const StillRunning = meta.story({
  decorators: [withWorkspace({ runs: [{ ...run, mode: 'background', end: null }] })],
})

/** Its run is gone from the list, but its session can still go on. */
export const RunTrimmed = meta.story()

/** The PR was pushed to since. */
export const OutdatedCode = meta.story({
  args: { report: { ...review, code: { ...review.code!, head: 'f00dfeed', snapshot: false } } },
})

/** The agent was deleted in Settings, so nothing can continue its session. */
export const AgentGone = meta.story({
  decorators: [withWorkspace({ runs: [run], setup: () => void agentsPreference.set([]) })],
})

/** The buttons drop their labels, so the agent's name stays. */
export const Narrow = meta.story({
  decorators: [inFrame('w-[420px] h-[600px]'), withWorkspace({ runs: [run] })],
})
