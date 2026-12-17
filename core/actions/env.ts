import type { CommandVariable } from '../agents/variables'
import type { PullRequest } from '../domain/types'

export interface PrVariable {
  name: string
  description: string
  value: (pr: PullRequest) => string
}

/**
 * What a command gets to know which PR it runs on. The checkout is usually on some
 * other branch, so it couldn't work that out itself. These are environment
 * variables, never text put into the command, because a branch name is other
 * people's text and a shell never runs an expanded variable as code.
 */
export const PR_VARIABLES: PrVariable[] = [
  { name: 'RVU_PR_NUMBER', description: 'PR number', value: pr => String(pr.number) },
  { name: 'RVU_PR_URL', description: 'PR on GitHub', value: pr => pr.url },
  { name: 'RVU_BRANCH', description: 'Head branch', value: pr => pr.headRef },
  { name: 'RVU_BASE_BRANCH', description: 'Base branch', value: pr => pr.baseRef },
  { name: 'RVU_HEAD_SHA', description: 'Head commit', value: pr => pr.headOid },
  { name: 'RVU_REPO', description: 'Repo, as owner/name', value: pr => pr.repo },
]

/** What a command gets from the Run menu. A prompt has both in its text. */
export const INPUT_VARIABLES: readonly CommandVariable[] = [
  { name: 'RVU_NOTE', description: 'The note you added' },
  { name: 'RVU_ITEMS', description: 'The comments and items you ticked' },
]

export function prEnv(pr: PullRequest): Record<string, string> {
  return Object.fromEntries(PR_VARIABLES.map(variable => [variable.name, variable.value(pr)]))
}

/**
 * Nobody types into a background run, so a credential prompt fails at once and
 * output goes straight to the terminal instead of a pager that waits for a key.
 */
export const BACKGROUND_ENV: Record<string, string> = {
  GIT_TERMINAL_PROMPT: '0',
  GIT_PAGER: 'cat',
  GH_PAGER: 'cat',
  PAGER: 'cat',
}

/** `$NAME` or `${NAME}`. */
const VARIABLE = /\$\{(\w+)\}|\$(\w+)/g

/** Whether a command reads the variable, and not one whose longer name starts with it. */
export function usesVariable(command: string, name: string): boolean {
  return [...command.matchAll(VARIABLE)].some(([, braced, plain]) => (braced ?? plain) === name)
}

/** The command with these values in place of its variables. Others stay as they are. */
export function fillVariables(command: string, values: Record<string, string>): string {
  return command.replace(
    VARIABLE,
    (variable: string, braced?: string, plain?: string) => values[braced ?? plain ?? ''] ?? variable,
  )
}
