import type { Action } from '@core/actions/action'
import type { RuleDraft } from '@core/domain/commentLinks'

const settingsOpen = ref(false)
const helpOpen = ref(false)
const shortcutsOpen = ref(false)
const commandBarOpen = ref(false)
const addRepoOpen = ref(false)
/** A PR link rule being made from a comment, or changed when it has an id. */
const linkRuleEdit = shallowRef<{ draft: RuleDraft, ruleId: string | null } | null>(null)
/** An action being made, or changed when there is one. */
const actionEdit = shallowRef<{ action: Action | null } | null>(null)

/** Dialogs that shortcuts and buttons in different places all need to reach. */
export function useAppDialogs() {
  return { settingsOpen, helpOpen, shortcutsOpen, commandBarOpen, addRepoOpen, linkRuleEdit, actionEdit }
}
