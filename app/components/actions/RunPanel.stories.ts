import preview from '../../../.storybook/preview'
import { API, WEB, asksPermission, prs, runs, session, snapshots } from '../../../.storybook/fixtures'
import { inFrame } from '../../../.storybook/frame'
import { withWorkspace } from '../../../.storybook/workspace'
import { useActionRuns } from '~/composables/useActionRuns'
import RunPanel from './RunPanel.vue'

// The running run has no output to show: its terminal attaches to a live process.
const meta = preview.meta({
  component: RunPanel,
  decorators: [
    inFrame('w-[420px] h-[700px]'),
    withWorkspace({ repos: [WEB, API], snapshots, selection: { kind: 'pr', prKey: prs.rateLimit.key } }),
  ],
  parameters: { layout: 'fullscreen' },
})

export const ThreeRuns = meta.story({ decorators: [withWorkspace({ runs })] })

/** Opened from the button, before any action ran. */
export const Empty = meta.story({})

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
