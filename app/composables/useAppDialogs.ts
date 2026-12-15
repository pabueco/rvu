import type { Action } from '@core/actions/action'
import type { Agent } from '@core/agents/agent'
import type { ReviewType } from '@core/agents/reviewType'
import type { RuleDraft } from '@core/domain/commentLinks'

/** Asks before stopping the runs that are going, to quit or to restart into an update. */
export interface StopRunsRequest {
  running: number
  reason: 'quit' | 'update'
  proceed: () => Promise<void>
  onCancel?: () => void
}

export type SettingsPane =
  | 'general'
  | 'notifications'
  | 'appearance'
  | 'replying'
  | 'code'
  | 'documents'
  | 'people'
  | 'links'
  | 'actions'
  | 'agents'
  | 'repos'

const settingsOpen = ref(false)
/** Kept while Settings is closed, so it opens where it was left. */
const settingsPane = ref<SettingsPane>('general')
const helpOpen = ref(false)
const shortcutsOpen = ref(false)
const commandBarOpen = ref(false)
const addRepoOpen = ref(false)
/** A PR link rule being made from a comment, or changed when it has an id. */
const linkRuleEdit = shallowRef<{ draft: RuleDraft; ruleId: string | null } | null>(null)
/** An action being made, or changed when there is one. */
const actionEdit = shallowRef<{ action: Action | null } | null>(null)
/** An agent being made, or changed when there is one. */
const agentEdit = shallowRef<{ agent: Agent | null } | null>(null)
/** A review type being made, or changed when there is one. */
const reviewTypeEdit = shallowRef<{ type: ReviewType | null } | null>(null)
const stopRunsRequest = shallowRef<StopRunsRequest | null>(null)
/** Asks before discarding the viewer's pending review, from either list of its comments. */
const discardReviewOpen = ref(false)
/** The document to ask about before removing it with its unsent comments. */
const removeDocumentId = ref<string | null>(null)

function openSettings(pane?: SettingsPane) {
  if (pane) settingsPane.value = pane
  settingsOpen.value = true
}

/** Dialogs that shortcuts and buttons in different places all need to reach. */
export function useAppDialogs() {
  return {
    settingsOpen,
    settingsPane,
    openSettings,
    helpOpen,
    shortcutsOpen,
    commandBarOpen,
    addRepoOpen,
    linkRuleEdit,
    actionEdit,
    agentEdit,
    reviewTypeEdit,
    stopRunsRequest,
    discardReviewOpen,
    removeDocumentId,
  }
}
