import preview from '../../../.storybook/preview'
import type { Item, Report } from '@core/agents/reports'
import { API, items, longReport, prs, questions, reports, snapshots } from '../../../.storybook/fixtures'
import { inFrame } from '../../../.storybook/frame'
import { withWorkspace } from '../../../.storybook/workspace'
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
