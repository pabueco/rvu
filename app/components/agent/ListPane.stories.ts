import preview from '../../../.storybook/preview'
import type { Item, Report } from '@core/agents/reports'
import {
  API,
  inspected,
  items,
  minutesAgo,
  longReport,
  prs,
  questions,
  reports,
  snapshots,
} from '../../../.storybook/fixtures'
import { inFrame } from '../../../.storybook/frame'
import { withWorkspace } from '../../../.storybook/workspace'
import { finishedRun } from '@core/testing/builders'
import { collapseKeys } from '@core/views/collapseKeys'
import { agentSelection } from '~/composables/agentSelection'
import { overrides as collapsed } from '~/composables/collapsed/overrides'
import ListPane from './ListPane.vue'

const meta = preview.meta({
  component: ListPane,
  decorators: [
    inFrame('w-[380px] h-[760px]'),
    withWorkspace({
      repos: [API],
      snapshots,
      selection: { kind: 'pr', prKey: prs.rateLimit.key },
      prTab: 'agent',
    }),
  ],
  parameters: { layout: 'fullscreen' },
})

const inReports = (...shown: Report[]): Item[] =>
  Object.values(items).filter(item => shown.some(report => report.key === item.reportKey))

export const Empty = meta.story()

/** A review with items in every state. The first one that needs the user shows. */
export const OneReport = meta.story({
  decorators: [withWorkspace({ reports: [reports.review], items: inReports(reports.review) })],
})

/** The checker disagrees with an item, which still needs the user. */
export const Disagreement = meta.story({
  decorators: [withWorkspace({ reports: [reports.review], items: [items.checkerDisagrees, items.anonymous] })],
})

const everything = withWorkspace({
  reports: Object.values(reports),
  items: Object.values(items),
  questions: Object.values(questions),
})

export const ReportsAndQuestions = meta.story({ decorators: [everything] })

/** The review's heading still says what needs the user, and that something in it is important. */
export const Collapsed = meta.story({
  decorators: [
    withWorkspace({
      reports: [reports.explain, reports.review],
      items: inReports(reports.explain, reports.review),
      setup: () => {
        collapsed.value = { [collapseKeys.report(reports.review.key, prs.rateLimit.key)]: true }
      },
    }),
  ],
})

/** Two explanations with nothing to decide start collapsed, below the review that has something. */
export const LongReportsCollapsed = meta.story({
  decorators: [
    withWorkspace({
      reports: [reports.explain, longReport.report, reports.review],
      items: [...inReports(reports.explain, reports.review), ...longReport.items],
    }),
  ],
})

/** Twenty items, once the user opened it. */
export const LongReport = meta.story({
  decorators: [
    withWorkspace({
      reports: [longReport.report],
      items: longReport.items,
      setup: () => {
        agentSelection.value = { prKey: prs.rateLimit.key, entry: { kind: 'item', key: longReport.items[3]!.key } }
        collapsed.value = { [collapseKeys.report(longReport.report.key, prs.rateLimit.key)]: false }
      },
    }),
  ],
})

/** Both steps ran and Codex checked Behavior: one item it disagrees with. The group sits above an older review. */
export const Inspected = meta.story({
  decorators: [
    withWorkspace({
      reports: [reports.review, ...inspected.reports],
      items: [...inReports(reports.review), ...inspected.items],
      inspections: [inspected.record],
    }),
  ],
})

const onPr = { prKey: prs.rateLimit.key, prTitle: prs.rateLimit.title }

/** Behavior is done and checked, while Problems still works. */
export const InspectionRunning = meta.story({
  decorators: [
    withWorkspace({
      reports: [inspected.reports[0]!],
      items: inspected.items.slice(0, 2),
      inspections: [
        { ...inspected.record, steps: inspected.record.steps.map(step => ({ ...step, checkRunId: null })) },
      ],
      inspecting: [prs.rateLimit.key],
      runs: [finishedRun('run-r21', minutesAgo(2), { ...onPr, actionName: 'Problems', end: null })],
    }),
  ],
})

/** Problems failed before it reported, which its line says, with a way to its run. */
export const StepFailed = meta.story({
  decorators: [
    withWorkspace({
      reports: [inspected.reports[0]!],
      items: inspected.items.slice(0, 2),
      inspections: [inspected.record],
      runs: [
        finishedRun('run-r21', minutesAgo(18), {
          ...onPr,
          actionName: 'Problems',
          end: { status: 'failed', at: minutesAgo(17), exitCode: 1, error: null },
        }),
      ],
    }),
  ],
})
