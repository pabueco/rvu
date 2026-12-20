import { isBackgroundPrompt, type Action, type PromptAction } from './action'

/** What Inspect runs, by action id. */
export interface InspectionSetting {
  steps: string[]
  checkActionId: string | null
}

export const NO_INSPECTION: InspectionSetting = { steps: [], checkActionId: null }

/** The names the one-time step replaces: the actions Behavior and Problems took over from. */
const REPLACED_NAMES = ['Review', 'Explain this PR']

/** The steps and the check that can run, in order: background prompts that still exist. */
export function inspectionActions(
  setting: InspectionSetting,
  actions: readonly Action[],
): { steps: PromptAction[]; check: PromptAction | null } {
  const backgroundPrompt = (id: string | null) => {
    const action = actions.find(candidate => candidate.id === id)
    return action && isBackgroundPrompt(action) ? action : null
  }

  return {
    steps: setting.steps.flatMap(id => backgroundPrompt(id) ?? []),
    check: backgroundPrompt(setting.checkActionId),
  }
}

/** The one-time step: Behavior, Problems and Check added, Review and Explain copies gone, and the setting naming the new ones. */
export function withInspectionDefaults(
  actions: readonly Action[],
  defaults: { steps: PromptAction[]; check: PromptAction },
): { actions: Action[]; setting: InspectionSetting } {
  const kept = actions.filter(({ name }) => !REPLACED_NAMES.includes(name))

  return {
    actions: [...kept, ...defaults.steps, defaults.check],
    setting: { steps: defaults.steps.map(({ id }) => id), checkActionId: defaults.check.id },
  }
}
