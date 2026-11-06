import { HostError, type RateBudget } from './interfaces'

export const FOCUSED_INTERVAL_MS = 30_000
export const UNFOCUSED_INTERVAL_MS = 60_000
export const FULL_WALK_INTERVAL_MS = 15 * 60_000
export const THREAD_SWEEP_INTERVAL_MS = 5 * 60_000
export const SIGNALS_SWEEP_INTERVAL_MS = 5 * 60_000
/** How often to ask who's involved when nothing else prompts it. */
export const INVOLVED_CHECK_INTERVAL_MS = 5 * 60_000
const MAX_BACKOFF_MS = 15 * 60_000
export const LOW_BUDGET_RATIO = 0.1

export interface DelayInput {
  focused: boolean
  consecutiveFailures: number
  lastError: unknown
  budget: RateBudget | null
  now: number
}

/** How long to wait before the next poll of a repo. */
export function nextDelayMs({ focused, consecutiveFailures, lastError, budget, now }: DelayInput): number {
  const base = focused ? FOCUSED_INTERVAL_MS : UNFOCUSED_INTERVAL_MS

  if (lastError instanceof HostError && lastError.retryAfterMs !== undefined) {
    return Math.min(Math.max(lastError.retryAfterMs, base), MAX_BACKOFF_MS)
  }
  if (consecutiveFailures > 0) {
    return Math.min(base * 2 ** consecutiveFailures, MAX_BACKOFF_MS)
  }
  if (budget && budget.remaining < budget.limit * LOW_BUDGET_RATIO) {
    return Math.min(Math.max(budget.resetAt - now, base), MAX_BACKOFF_MS)
  }
  return base
}
