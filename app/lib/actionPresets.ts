import type { CommandAction, PromptAction } from '@core/actions/action'
import { BEHAVIOR_PROMPT, CHECK_PROMPT, PROBLEMS_PROMPT } from './agentPrompts'

export type PresetPrompt = Omit<PromptAction, 'id' | 'repos'>

export interface ActionPreset {
  description: string
  action: Omit<CommandAction, 'id' | 'repos'> | PresetPrompt
}

const ADDRESS_COMMENTS =
  "Look at each comment below and check whether it's right. Fix what is, and tell me what you left and why. " +
  "Commit the changes and push when you're done."

const CHECK_OUT =
  'Check this PR out so I can work on it. Use a worktree of this repo whose PR is merged or closed and that has ' +
  "nothing uncommitted. If there's none, add a new one next to this folder. Don't touch worktrees with uncommitted " +
  'changes.'

/** Reads the PR for the default agent, in the background. */
const readingPrompt = (name: string, prompt: string, takesItems: boolean): PresetPrompt => ({
  name,
  does: 'prompt',
  prompt,
  takesItems,
  agentId: null,
  mode: 'background',
  checksOutPr: false,
})

const BEHAVIOR = readingPrompt('Behavior', BEHAVIOR_PROMPT, false)
const PROBLEMS = readingPrompt('Problems', PROBLEMS_PROMPT, false)
const CHECK = readingPrompt('Check', CHECK_PROMPT, true)

/** What everyone gets once, to change or delete, and what Inspect runs from them. */
export const INSPECTION_DEFAULTS: { steps: PresetPrompt[]; check: PresetPrompt } = {
  steps: [BEHAVIOR, PROBLEMS],
  check: CHECK,
}

/**
 * Examples the action editor offers to start from. Picking one only copies its fields
 * into the editor, so nothing remembers which preset an action came from.
 */
export const ACTION_PRESETS: readonly ActionPreset[] = [
  { description: 'An agent maps what the PR does, by behavior', action: BEHAVIOR },
  { description: 'An agent looks for problems the PR causes', action: PROBLEMS },
  { description: 'An agent tries to disprove each item it is given', action: CHECK },
  {
    description: 'An agent checks the ticked comments and fixes what’s right',
    action: {
      name: 'Address comments',
      does: 'prompt',
      prompt: ADDRESS_COMMENTS,
      takesItems: true,
      agentId: null,
      mode: 'terminal',
      checksOutPr: false,
    },
  },
  {
    description: 'Runs pnpm test once, in the background',
    action: {
      name: 'Test',
      does: 'command',
      command: 'CI=1 pnpm test',
      mode: 'background',
      checksOutPr: false,
    },
  },
  {
    description: 'An agent finds a worktree that’s free, or adds one',
    action: {
      name: 'Check out with Claude',
      does: 'prompt',
      prompt: CHECK_OUT,
      takesItems: false,
      agentId: null,
      mode: 'terminal',
      checksOutPr: true,
    },
  },
]
