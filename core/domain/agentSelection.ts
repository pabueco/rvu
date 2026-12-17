/** An entry of a PR's Agent tab: a report's heading, one of its items, or a question about a comment or lines. */
export type AgentSelection =
  { kind: 'report'; key: string } | { kind: 'item'; key: string } | { kind: 'question'; id: string }

/** Tells the entries of one PR apart. */
export const selectionId = (entry: AgentSelection): string =>
  entry.kind === 'question' ? `question:${entry.id}` : `${entry.kind}:${entry.key}`
