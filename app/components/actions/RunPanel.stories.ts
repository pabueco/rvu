import preview from '../../../.storybook/preview'
import {
  API,
  WEB,
  actions,
  asksPermission,
  minutesAgo,
  prs,
  runs,
  session,
  terminalRun,
  snapshots,
} from '../../../.storybook/fixtures'
import { inFrame } from '../../../.storybook/frame'
import { withWorkspace } from '../../../.storybook/workspace'
import { actionsPreference } from '~/composables/preferences/settings'
import { useActionRuns } from '~/composables/useActionRuns'
import { useRunPanel } from '~/composables/useRunPanel'
import RunPanel from './RunPanel.vue'

// The running run has no output to show: its terminal attaches to a live process.
const meta = preview.meta({
  component: RunPanel,
  decorators: [
    inFrame('w-[420px] h-[700px]'),
    withWorkspace({
      repos: [WEB, API],
      snapshots,
      selection: { kind: 'pr', prKey: prs.rateLimit.key },
      setup: () => void actionsPreference.set(actions),
    }),
  ],
  parameters: { layout: 'fullscreen' },
})

export const ThreeRuns = meta.story({ decorators: [withWorkspace({ runs })] })

/** Opened from the button, before any action ran. */
export const Empty = meta.story({})

/** Selected: a run whose folder is being prepared, as while its PR is fetched. */
export const Starting = meta.story({
  decorators: [
    withWorkspace({
      runs,
      setup: () => {
        const { starting } = useActionRuns()
        const run = runs.find(r => !r.end)!
        starting.value = new Set([run.id])
        useRunPanel().selectedRunId.value = run.id
      },
    }),
  ],
})

/** Opened from the header's terminal button, selected. */
export const TerminalOpen = meta.story({
  decorators: [
    withWorkspace({
      runs: [terminalRun, ...runs],
      setup: () => {
        useRunPanel().selectedRunId.value = terminalRun.id
      },
    }),
  ],
})

export const OnlyFinished = meta.story({ decorators: [withWorkspace({ runs: runs.filter(r => r.end) })] })

/** Selected, so its header shows too. */
export const SessionNeedsYou = meta.story({
  decorators: [
    withWorkspace({
      runs: [session, ...runs.filter(r => r.end)],
      runStates: { [session.id]: asksPermission },
      setup: () => {
        useRunPanel().selectedRunId.value = session.id
      },
    }),
  ],
})

/** Selected: without its prompt, the header offers no Run again. */
export const DeletedPrompt = meta.story({
  decorators: [
    withWorkspace({
      runs: [{ ...session, end: { status: 'succeeded', at: minutesAgo(1) } }],
      setup: () => {
        void actionsPreference.set([])
        useRunPanel().selectedRunId.value = session.id
      },
    }),
  ],
})
