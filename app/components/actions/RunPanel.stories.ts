import { promptAction } from '@core/testing/builders'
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
  snapshots,
} from '../../../.storybook/fixtures'
import { inFrame } from '../../../.storybook/frame'
import { withWorkspace } from '../../../.storybook/workspace'
import { actionsPreference } from '~/composables/preferences/settings'
import { useActionRuns } from '~/composables/useActionRuns'
import { preparing } from '~/composables/usePrActions'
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

/** A prompt in the background whose PR is being fetched, above a run from before. */
export const GettingReady = meta.story({
  decorators: [
    withWorkspace({
      runs: runs.filter(r => r.end),
      setup: () => {
        const action = promptAction({ id: 'review', name: 'Review', mode: 'background' })
        preparing.value = new Map([
          ['review', { action, prKey: prs.rateLimit.key, runId: new Promise<null>(() => {}) }],
        ])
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
        useActionRuns().selectedRunId.value = session.id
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
        useActionRuns().selectedRunId.value = session.id
      },
    }),
  ],
})
