import type { ReviewType } from '@core/agents/reviewType'
import { REVIEW_TYPE_PRESETS } from '../../app/lib/reviewTypePresets'
import { agents } from './agents'

/** The viewer's review types, as Settings › Agents keeps them: each preset saved on its preset's agent. */
export const reviewTypes: ReviewType[] = REVIEW_TYPE_PRESETS.map((preset, index) => ({
  id: `review-type-${index}`,
  agentId: agents.find(agent => agent.name === preset.agentName)?.id ?? null,
  ...preset.type,
}))
