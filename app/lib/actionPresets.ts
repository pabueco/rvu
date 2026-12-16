import type { CommandAction, PromptAction } from '@core/actions/action'
import { EXPLAIN_PROMPT, REVIEW_PROMPT } from './agentPrompts'

export interface ActionPreset {
  description: string
  action: Omit<CommandAction, 'id' | 'repos'> | Omit<PromptAction, 'id' | 'repos'>
}

const ADDRESS_COMMENTS =
  "Look at each comment below and check whether it's right. Fix what is, and tell me what you left and why. " +
  "Commit the changes and push when you're done."

const CHECK_OUT =
  'Check this PR out so I can work on it. Use a worktree of this repo whose PR is merged or closed and that has ' +
  "nothing uncommitted. If there's none, add a new one next to this folder. Don't touch worktrees with uncommitted " +
  'changes.'

/** Reads the PR and reports on it. */
const readingPrompt = (name: string, prompt: string): ActionPreset['action'] => ({
  name,
  does: 'prompt',
  prompt,
  takesItems: false,
  agentId: null,
  mode: 'background',
  checksOutPr: false,
})

const REVIEW = readingPrompt('Review', REVIEW_PROMPT)
const EXPLAIN = readingPrompt('Explain this PR', EXPLAIN_PROMPT)

/** What everyone gets once, to change or delete. */
export const DEFAULT_ACTIONS: readonly ActionPreset['action'][] = [REVIEW, EXPLAIN]

/**
 * Examples the action editor offers to start from. Picking one only copies its fields
 * into the editor, so nothing remembers which preset an action came from.
 */
export const ACTION_PRESETS: readonly ActionPreset[] = [
  { description: 'An agent looks for problems the PR causes', action: REVIEW },
  { description: 'An agent compares the PR with its description', action: EXPLAIN },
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
