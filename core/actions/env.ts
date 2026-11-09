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
  { name: 'CODECOMMS_PR_NUMBER', description: 'PR number', value: pr => String(pr.number) },
  { name: 'CODECOMMS_PR_URL', description: 'PR on GitHub', value: pr => pr.url },
  { name: 'CODECOMMS_BRANCH', description: 'Head branch', value: pr => pr.headRef },
  { name: 'CODECOMMS_BASE_BRANCH', description: 'Base branch', value: pr => pr.baseRef },
  { name: 'CODECOMMS_HEAD_SHA', description: 'Head commit', value: pr => pr.headOid },
  { name: 'CODECOMMS_REPO', description: 'Repo, as owner/name', value: pr => pr.repo },
]

export function prEnv(pr: PullRequest): Record<string, string> {
  return Object.fromEntries(PR_VARIABLES.map(variable => [variable.name, variable.value(pr)]))
}

/** Nobody sees a background run's prompts, so a credential prompt fails at once instead of waiting forever. */
export const BACKGROUND_ENV: Record<string, string> = { GIT_TERMINAL_PROMPT: '0' }
