import type { ReviewType } from '@core/agents/reviewType'

export interface ReviewTypePreset {
  name: string
  description: string
  /** The agent preset it runs on, by name. The editor picks the viewer's agent of that name. */
  agentName: string
  type: Omit<ReviewType, 'id' | 'agentId'>
}

/** Examples the review type editor offers to start from. Picking one only copies its text into the editor. */
export const REVIEW_TYPE_PRESETS: readonly ReviewTypePreset[] = [
  {
    name: 'Thorough',
    description: 'Regressions first, then the change as a whole',
    agentName: 'Claude Code · Opus',
    type: {
      name: 'Thorough',
      instructions: `Look for regressions first: what worked before this PR and doesn't now, in the files it changes and in code that calls them. Look hardest at behavior changes the description doesn't mention.
Then whether the change makes sense as a whole: responsibilities in the right place, dependencies pointing one way, no second way of doing what the codebase already does one way.
Raise naming only when a name misleads. Skip style a linter catches, and hardening, performance and test advice unless something concretely breaks.

Write plain, short sentences. Name code by its identifiers, in backticks. Titles state the problem: "Retry never stops after a 401", not "Retry logic". No praise and no hedging.`,
      kinds: [
        { name: 'Regression', meaning: 'Worked before, breaks now' },
        { name: 'Bug', meaning: 'Wrong in the new code' },
        { name: 'Performance', meaning: 'Slower or heavier than before' },
        { name: 'Architecture', meaning: "Doesn't fit how the code is organized" },
        { name: 'Naming', meaning: 'A name that misleads' },
      ],
      breakdown: true,
      checkBotComments: true,
    },
  },
  {
    name: 'Code quality',
    description: "How it's built: layers, names, duplication",
    agentName: 'Claude Code · Sonnet',
    type: {
      name: 'Code quality',
      instructions: `Review how the change is built, not whether it works: logic in the wrong layer, a second way of doing what the codebase already does one way, code duplicated where the codebase has a helper, names that mislead, code that's hard to follow. Before calling something out of place, find how the codebase already does it, and cite that. Raise only what will cost real work on the next change here.

Write plain, short sentences. Name code by its identifiers, in backticks. No praise and no hedging.`,
      kinds: [
        { name: 'Architecture', meaning: "Doesn't fit how the code is organized" },
        { name: 'Duplication', meaning: 'Does what existing code already does' },
        { name: 'Naming', meaning: 'A name that misleads' },
        { name: 'Readability', meaning: 'Hard to follow for the next person' },
      ],
      breakdown: false,
      checkBotComments: false,
    },
  },
  {
    name: 'High level',
    description: 'What the PR does, against its description',
    agentName: 'Claude Code · Opus',
    type: {
      name: 'High level',
      instructions: `Map the PR for someone who wants the big picture before reading code: what it does, how that compares with what the description says, and what it changes that the description doesn't mention. Keep summaries about intent and how the pieces connect, not about single lines.

Write plain, short sentences. Name code by its identifiers, in backticks. No praise and no hedging.`,
      kinds: [],
      breakdown: true,
      checkBotComments: false,
    },
  },
]
