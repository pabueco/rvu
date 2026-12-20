import preview from '../../../.storybook/preview'
import type { Item as ReportItem } from '@core/agents/reports'
import {
  API,
  agents,
  draftedItem,
  fileTexts,
  itemChat,
  itemDraft,
  items,
  laterHistory,
  longLines,
  longLinesTexts,
  problemUnder,
  prs,
  pushedLater,
  questionsHistory,
  reports,
  snapshotOf,
  snapshots,
} from '../../../.storybook/fixtures'
import { inFrame } from '../../../.storybook/frame'
import { withWorkspace, type WorkspaceSeed } from '../../../.storybook/workspace'
import { agentsPreference } from '~/composables/preferences/settings'
import Item from './Item.vue'

const meta = preview.meta({
  component: Item,
  decorators: [
    inFrame('w-[900px] h-[760px]'),
    withWorkspace({
      repos: [API],
      snapshots,
      selection: { kind: 'pr', prKey: prs.rateLimit.key },
      prTab: 'agent',
      reports: Object.values(reports),
      items: Object.values(items),
      history: questionsHistory,
      files: fileTexts,
      setup: () => void agentsPreference.set(agents),
    }),
  ],
  parameters: { layout: 'fullscreen' },
})

/** Each story shows one item, seeded with what it depends on. */
const showing = (item: ReportItem, seed: WorkspaceSeed = {}) => ({
  args: { item },
  decorators: [withWorkspace(seed)],
})

export const NeedsYou = meta.story(showing(items.anonymous))

export const Important = meta.story(showing(items.cutOff))

/** With the user's own note, which they can change. */
export const Agreed = meta.story(showing(items.agreed))

/** jonas pushed a change to its lines after the report. */
export const CodeChanged = meta.story(
  showing(items.cutOff, { snapshots: [pushedLater(snapshotOf.rateLimit)], history: laterHistory }),
)

/** Its comment is written, and waits to be sent. */
export const Drafted = meta.story(showing(draftedItem, { drafts: [itemDraft] }))

/** Codex read the same lines and agrees. */
export const CheckerAgrees = meta.story(showing(items.checkerAgrees))

/** Codex disagrees, with its note and the lines that show it. */
export const CheckerDisagrees = meta.story(showing(items.checkerDisagrees))

/** An item the agent marked on this one, with what Codex said about it. */
export const WithProblemsUnder = meta.story(showing(items.cutOff, { items: [items.cutOff, problemUnder] }))

/** With the agent's note, which is only to be read. */
export const DoneByAgent = meta.story(showing(items.doneByAgent))

export const Dismissed = meta.story(showing(items.dismissed))

export const WithChat = meta.story(showing(items.cutOff, { questions: [itemChat] }))

/** Points at a comment, which it can be a reply to. */
export const OnAComment = meta.story(showing(items.onComment))

export const LongSnippet = meta.story(
  showing(
    { ...items.anonymous, references: [{ kind: 'lines', ...longLines }] },
    { files: { ...fileTexts, ...longLinesTexts } },
  ),
)
