import preview from '../../../.storybook/preview'
import { agents, inspected, inspectionFixtures, prs } from '../../../.storybook/fixtures'
import { inFrame } from '../../../.storybook/frame'
import { finishedRun } from '@core/testing/builders'
import { withWorkspace } from '../../../.storybook/workspace'
import { actionsPreference, agentsPreference, inspectionPreference } from '~/composables/preferences/settings'
import InspectionStrip from './InspectionStrip.vue'

const { behavior, problems, check } = inspectionFixtures
const claude = agents.find(({ name }) => name === 'Claude Code · Opus')
const codex = agents.find(({ name }) => name === 'Codex')

const meta = preview.meta({
  component: InspectionStrip,
  args: { pr: prs.rateLimit },
  decorators: [
    inFrame('w-[720px] p-4'),
    withWorkspace({
      reports: inspected.reports,
      items: inspected.items,
      setup: () => {
        void agentsPreference.set([claude!, codex!])
        void actionsPreference.set([behavior, problems, { ...check, agentId: codex!.id }])
        void inspectionPreference.set({ steps: [behavior.id, problems.id], checkActionId: check.id })
      },
    }),
  ],
  parameters: { layout: 'fullscreen' },
})

const withInspection = (record = inspected.record, going: string[] = []) =>
  withWorkspace({ inspections: [record], inspecting: going })

export const NotRun = meta.story()

/** The check is on the same agent as the steps. */
export const OneAgent = meta.story({
  decorators: [
    withWorkspace({
      setup: () => void actionsPreference.set([behavior, problems, check]),
    }),
  ],
})

export const NoAgent = meta.story({
  decorators: [withWorkspace({ setup: () => void agentsPreference.set([]) })],
})

export const Running = meta.story({
  decorators: [
    withInspection(
      { ...inspected.record, steps: inspected.record.steps.map(step => ({ ...step, checkRunId: null })) },
      [prs.rateLimit.key],
    ),
  ],
})

export const Done = meta.story({ decorators: [withInspection()] })

/** The PR got a commit after the inspection read it. */
export const PushedSince = meta.story({
  decorators: [withInspection({ ...inspected.record, head: 'before-the-push' })],
})

/** The check ended failed, say on an expired login, so the strip offers to start over. */
export const CheckFailed = meta.story({
  decorators: [
    withInspection(),
    withWorkspace({
      runs: [
        finishedRun('run-check', new Date(Date.now() - 20 * 60_000).toISOString(), {
          end: { status: 'failed', at: new Date(Date.now() - 19 * 60_000).toISOString(), exitCode: 1, error: null },
        }),
      ],
    }),
  ],
})
