import type { Action } from '@core/actions/action'
import type { Agent } from '@core/agents/agent'
import type { RuleDraft } from '@core/domain/commentLinks'

/** Asks before stopping the runs that are going, to quit or to restart into an update. */
export interface StopRunsRequest {
  running: number
  reason: 'quit' | 'update'
  proceed: () => Promise<void>
  onCancel?: () => void
}

/** A question the user answers with yes or no, in `ConfirmDialog`. */
interface ConfirmQuestion {
  title: string
  description?: string
  /** What it's about, a line each. */
  details?: string[]
  /** The button that says yes. */
  confirm: string
  /** For what can't be taken back. */
  color?: 'error'
}

/** One way to go on, in `ChoiceDialog`. */
export interface Choice<T = unknown> {
  label: string
  icon: string
  /** Small, at the end of its line. */
  note?: string
  /** The folder it's about, in place of a note. */
  folder?: string
  value: T
}

/** A question the user answers with one of the choices, in `ChoiceDialog`. */
interface ChoiceQuestion<T = unknown> {
  title: string
  description: string
  choices: Choice<T>[]
}

/** A question whose dialog is open. */
type Asked<Question, Answer> = Question & { answer: (answer: Answer) => void }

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
  | 'inspection'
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
const stopRunsRequest = shallowRef<StopRunsRequest | null>(null)
const confirmRequest = shallowRef<Asked<ConfirmQuestion, boolean> | null>(null)
const choiceRequest = shallowRef<Asked<ChoiceQuestion, Choice | null> | null>(null)

function openSettings(pane?: SettingsPane) {
  if (pane) settingsPane.value = pane
  settingsOpen.value = true
}

/** Opens the question's dialog. `closed` answers one that's still open there. */
function ask<Question, Answer>(
  request: Ref<Asked<Question, Answer> | null>,
  question: Question,
  closed: Answer,
): Promise<Answer> {
  request.value?.answer(closed)

  return new Promise(resolve => {
    const answer = (given: Answer) => {
      request.value = null
      resolve(given)
    }
    request.value = { ...question, answer }
  })
}

/** Asks in `ConfirmDialog`. False when the user cancels or closes it. */
const confirm = (question: ConfirmQuestion) => ask<ConfirmQuestion, boolean>(confirmRequest, question, false)

/** Asks in `ChoiceDialog`. Null when the user closes it or is asked something else. */
async function choose<T>(question: ChoiceQuestion<T>): Promise<T | null> {
  const picked = await ask<ChoiceQuestion, Choice | null>(choiceRequest, question, null)
  return question.choices.find(choice => choice === picked)?.value ?? null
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
    stopRunsRequest,
    confirmRequest,
    confirm,
    choiceRequest,
    choose,
  }
}
