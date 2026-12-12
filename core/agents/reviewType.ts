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
  checkBotComments: boolean
}

const kindKey = (kind: FindingKind) => kind.name.trim().toLowerCase()

/** What's wrong with a review type, or null when it can be saved. */
export function validateReviewType(type: ReviewType, agents: readonly Agent[]): string | null {
  if (!type.name.trim()) return 'Give the review type a name.'
  if (!reviewAgent(type, agents)) return 'Pick the agent that runs it.'
  if (type.kinds.length === 0) return 'Add at least one finding kind.'
  if (type.kinds.some(kind => !kindKey(kind))) return 'Give every finding kind a name.'

  const firstNamed = new Map<string, string>()
  for (const kind of type.kinds) {
    const first = firstNamed.get(kindKey(kind))
    if (first) return `Two finding kinds are called "${first}".`
    firstNamed.set(kindKey(kind), kind.name.trim())
  }

  return null
}

/** The agent that runs the review type, or null when none is picked or it was removed. */
export function reviewAgent(type: ReviewType, agents: readonly Agent[]): Agent | null {
  return agents.find(agent => agent.id === type.agentId) ?? null
}

/** What a review type's row says after its name: "Claude Code · Opus · bot comments". */
export function reviewTypeSummary(type: ReviewType, agents: readonly Agent[]): string {
  const agent = reviewAgent(type, agents)
  const parts = [agent?.name ?? 'its agent is gone']
  if (type.checkBotComments) parts.push('bot comments')

  return parts.join(' · ')
}
