import type { Agent } from './agent'

export interface FindingKind {
  name: string
  meaning: string
}

/** One kind of review: which agent does it, and what it looks for. */
export interface ReviewType {
  id: string
  name: string
  /** Null until picked; one that names a removed agent can't run. */
  agentId: string | null
  instructions: string
  kinds: FindingKind[]
  /** Break down the PR: map its parts against the description, before any findings. */
  breakdown: boolean
  checkBotComments: boolean
}

const kindKey = (kind: FindingKind) => kind.name.trim().toLowerCase()

/** What's wrong with a review type, or null when it can be saved. */
export function validateReviewType(type: ReviewType, agents: readonly Agent[]): string | null {
  if (!type.name.trim()) return 'Give the review type a name.'
  if (!reviewAgent(type, agents)) return 'Pick the agent that runs it.'
  if (type.kinds.length === 0 && !type.breakdown) return 'Add at least one finding kind, or turn on Break down the PR.'
  if (type.kinds.some(kind => !kindKey(kind))) return 'Give every finding kind a name.'

  const firstNamed = new Map<string, string>()
  for (const kind of type.kinds) {
    const first = firstNamed.get(kindKey(kind))
    if (first) return `Two finding kinds are called "${first}".`
    firstNamed.set(kindKey(kind), kind.name.trim())
  }

  // A point that holds is a finding, so a type without kinds has nowhere to put one.
  if (type.checkBotComments && type.kinds.length === 0) return 'Checking bot comments needs at least one finding kind.'

  return null
}

/** What a review of this type does: map the PR, look for findings, or both. */
export type ReviewScope = 'findings' | 'map' | 'map-and-findings'

export function reviewScope(type: Pick<ReviewType, 'kinds' | 'breakdown'>): ReviewScope {
  if (!type.breakdown) return 'findings'

  return type.kinds.length === 0 ? 'map' : 'map-and-findings'
}

/** A type as saved before Breakdown existed reads with it off. */
export function storedReviewType(stored: Omit<ReviewType, 'breakdown'> & { breakdown?: boolean }): ReviewType {
  return { ...stored, breakdown: stored.breakdown ?? false }
}

/** The agent that runs the review type, or null when none is picked or it was removed. */
export function reviewAgent(type: ReviewType, agents: readonly Agent[]): Agent | null {
  return agents.find(agent => agent.id === type.agentId) ?? null
}

/** What a review type's row says after its name: "Claude Code · Opus · Breakdown, bot comments". */
export function reviewTypeSummary(type: ReviewType, agents: readonly Agent[]): string {
  const agent = reviewAgent(type, agents)
  const switches: string[] = []
  if (type.breakdown) switches.push(type.kinds.length === 0 ? 'Breakdown only' : 'Breakdown')
  if (type.checkBotComments) switches.push('bot comments')

  return [agent?.name ?? 'its agent is gone', ...(switches.length ? [switches.join(', ')] : [])].join(' · ')
}
