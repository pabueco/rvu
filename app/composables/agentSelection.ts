import { shallowRef } from 'vue'
import type { AgentSelection } from '@core/domain/agentSelection'
import { collapseKeys } from '@core/views/collapseKeys'
import { useCollapsed } from './useCollapsed'
import { useReports } from './useReports'
import { useWorkspace } from './useWorkspace'

// On its own, as runs, questions and notifications all open the Agent tab, and it shows all of them.

/** One for the whole app: what the Agent tab shows. Every PR has an `i1`, so it names the PR too. */
export const agentSelection = shallowRef<{ prKey: string; entry: AgentSelection } | null>(null)

/** The report the tab shows, also by one of its items. Null while the tab isn't on screen. `useAgentTab` sets it. */
export const reportOnScreen = shallowRef<{ prKey: string; key: string } | null>(null)

/**
 * An item's report opens with it. From then on it's open because the viewer looked into it, so it doesn't close over
 * the item once nothing in it awaits them any more.
 */
export function selectOnAgentTab(prKey: string, entry: AgentSelection) {
  agentSelection.value = { prKey, entry }

  const item = entry.kind === 'item' ? useReports().itemOf(prKey, entry.key) : null
  if (item) useCollapsed().expand(collapseKeys.report(item.reportKey, prKey))
}

/** From a notification or a link: the PR's Agent tab, with the entry selected. */
export function openOnAgentTab(prKey: string, entry: AgentSelection) {
  const { openPr, prTab } = useWorkspace()
  openPr(prKey)
  prTab.value = 'agent'
  selectOnAgentTab(prKey, entry)
}
