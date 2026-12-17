import type { Action } from '@core/actions/action'
import type { StartOptions } from '@core/actions/run'
import type { Agent } from '@core/agents/agent'
import type { RuleDraft } from '@core/domain/commentLinks'
import type { PullRequest } from '@core/domain/types'
import type { LocalWorktree } from '@core/domain/worktrees'

/** Asks before stopping the runs that are going, to quit or to restart into an update. */
export interface StopRunsRequest {
  running: number
  reason: 'quit' | 'update'
  proceed: () => Promise<void>
  onCancel?: () => void
}

/** An action waiting for its PR to be checked out, with what it starts with then. */
export interface CheckoutRequest {
  pr: PullRequest
  action: Action
  options: StartOptions
}

/** A question the viewer answers with yes or no, in `ConfirmDialog`. */
export interface ConfirmRequest {
  title: string
  description?: string
  /** What it's about, a line each. */
  details?: string[]
  /** The button that says yes. */
  confirm: string
  /** For what can't be taken back. */
  color?: 'error'
  answer: (yes: boolean) => void
}

/** Where a run works: a folder of the viewer's, or rvu's own copy of the PR when it's null. */
export interface RunPlace {
  folder: string | null
}

/** Asks where a run should work, in `PlaceDialog`. */
export interface PlaceRequest {
  title: string
  pr: PullRequest
  /** The folders the PR is checked out in. */
  worktrees: LocalWorktree[]
  /** Whether rvu's own copy will be at the newest commit. It may not while an agent works there. Null if it won't do. */
  copy: 'newest' | 'in use' | null
  /** Null when the viewer closes it. */
  answer: (place: RunPlace | null) => void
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
const checkoutRequest = shallowRef<CheckoutRequest | null>(null)
const stopRunsRequest = shallowRef<StopRunsRequest | null>(null)
const confirmRequest = shallowRef<ConfirmRequest | null>(null)
const placeRequest = shallowRef<PlaceRequest | null>(null)

function openSettings(pane?: SettingsPane) {
  if (pane) settingsPane.value = pane
  settingsOpen.value = true
}

/** Asks in `ConfirmDialog`. False when the viewer cancels or closes it. */
function confirm(question: Omit<ConfirmRequest, 'answer'>): Promise<boolean> {
  confirmRequest.value?.answer(false)

  return new Promise(resolve => {
    const answer = (yes: boolean) => {
      confirmRequest.value = null
      resolve(yes)
    }
    confirmRequest.value = { ...question, answer }
  })
}

/** Asks in `PlaceDialog`. Null when the viewer closes it. */
function askPlace(question: Omit<PlaceRequest, 'answer'>): Promise<RunPlace | null> {
  placeRequest.value?.answer(null)

  return new Promise(resolve => {
    const answer = (place: RunPlace | null) => {
      placeRequest.value = null
      resolve(place)
    }
    placeRequest.value = { ...question, answer }
  })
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
    checkoutRequest,
    stopRunsRequest,
    confirmRequest,
    confirm,
    placeRequest,
    askPlace,
  }
}
