import { computed, effectScope, watch } from 'vue'
import { selectionId, type AgentSelection } from '@core/domain/agentSelection'
import {
  agentEntries,
  firstToShow,
  isReportOf,
  nextAwaiting,
  shownEntry,
  startsCollapsed,
  visibleRows,
  type AgentEntry,
  type ReportEntry,
} from '@core/views/agentList'
import type { Branch, Inspection } from '@core/actions/inspection'
import { collapseKeys } from '@core/views/collapseKeys'
import { stepItem } from '@core/views/navigation'
import { agentSelection, reportOnScreen, selectOnAgentTab } from './agentSelection'
import { useAgentQuestions } from './useAgentQuestions'
import { useCollapsed } from './useCollapsed'
import { useInspections } from './useInspections'
import { useReports } from './useReports'
import { useWorkspace } from './useWorkspace'

/** The PR whose Agent tab is on screen. */
const prOnTab = computed(() => {
  const { selection, currentPr, prTab } = useWorkspace()
  const onTab = selection.value.kind === 'pr' && prTab.value === 'agent'
  return onTab ? (currentPr.value?.key ?? null) : null
})

// Set by `init`, so that importing this file doesn't start the inspections.
let inspections: ReturnType<typeof useInspections>

/** The newest inspection of the PR on screen, and what its steps stand at. */
const inspected = computed(() => {
  const prKey = prOnTab.value
  const inspection = prKey && inspections.inspectionOf(prKey)
  return inspection ? { inspection, branches: inspections.branchesOf(prKey) } : null
})

const inspectedKeys = computed(() => inspected.value?.branches.flatMap(({ report }) => report?.key ?? []) ?? [])

const entries = computed<AgentEntry[]>(() => {
  const prKey = prOnTab.value
  if (prKey === null) return []

  const { reportsOf, itemsOf } = useReports()
  const conversations = useAgentQuestions().conversations.value.filter(conversation => conversation.prKey === prKey)
  return agentEntries(reportsOf(prKey), itemsOf(prKey), conversations, inspectedKeys.value)
})

/** The newest inspection with its reports, which come first in `entries`. */
const group = computed<{ inspection: Inspection; branches: Branch[]; entries: ReportEntry[] } | null>(() => {
  if (!inspected.value) return null

  return { ...inspected.value, entries: entries.value.filter(entry => isReportOf(entry, inspectedKeys.value)) }
})

/** What the list shows besides the group. */
const others = computed<AgentEntry[]>(() => entries.value.filter(entry => !isReportOf(entry, inspectedKeys.value)))

/** What the tab shows beside its list. Null while it isn't on screen. */
const selected = computed(() => {
  const selection = agentSelection.value
  return selection && selection.prKey === prOnTab.value ? shownEntry(entries.value, selection.entry) : null
})

/** The report that shows, or one of its items. */
const shownReport = computed(() => {
  const shown = selected.value
  return shown && shown.kind !== 'question' ? shown.report : null
})

const isSelected = (entry: AgentSelection): boolean =>
  selected.value !== null &&
  agentSelection.value !== null &&
  selectionId(agentSelection.value.entry) === selectionId(entry)

const collapseArgs = ({ report, items }: ReportEntry) =>
  [collapseKeys.report(report.key, report.prKey), startsCollapsed(items)] as const

const isCollapsed = (entry: AgentEntry): boolean =>
  entry.kind === 'report' && useCollapsed().isCollapsed(...collapseArgs(entry))

function select(entry: AgentSelection) {
  if (prOnTab.value !== null) selectOnAgentTab(prOnTab.value, entry)
}

/** The selection never stays on an item that's out of view: it goes to its report. */
function toggle(entry: ReportEntry) {
  useCollapsed().toggle(...collapseArgs(entry))

  const shown = selected.value
  const isIn = shown?.kind === 'item' && shown.report.key === entry.report.key
  if (isIn && isCollapsed(entry)) select({ kind: 'report', key: entry.report.key })
}

function step(direction: 1 | -1) {
  const current = agentSelection.value
  const next = stepItem(
    {
      items: visibleRows(entries.value, isCollapsed),
      keyOf: selectionId,
      currentKey: current && selectionId(current.entry),
      lastIndex: 0,
    },
    direction,
  )
  if (next) select(next)
}

function selectNextAwaiting() {
  const next = nextAwaiting(entries.value, agentSelection.value?.entry ?? null)
  if (next) select(next)
}

let initialized = false

function init() {
  if (initialized) return
  initialized = true
  // Here and not only in `entries`, which would otherwise start them while it's being computed.
  useReports()
  useAgentQuestions()
  inspections = useInspections()
  // For the app's life, not the first caller's.
  effectScope(true).run(() => {
    watch(
      [entries, selected],
      () => {
        if (selected.value) return
        const first = firstToShow(entries.value, isCollapsed)
        if (first) select(first)
      },
      { immediate: true },
    )
    // By its key, so going from item to item in it, or a change of it, doesn't bring it on screen again.
    watch(
      [() => shownReport.value?.prKey, () => shownReport.value?.key],
      ([prKey, key]) => {
        reportOnScreen.value = prKey && key ? { prKey, key } : null
      },
      { immediate: true },
    )
  })
}

/** The Agent tab of the PR on screen: what agents reported and the user asked, and which of it shows. */
export function useAgentTab() {
  init()
  return { entries, group, others, selected, isSelected, select, step, selectNextAwaiting, isCollapsed, toggle }
}
