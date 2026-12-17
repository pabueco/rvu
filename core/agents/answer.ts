import type { Answer } from './conversation'
import type { McpTool } from './mcp'
import { fieldsOf, parseReferences, placeOfLines, REFERENCES_SCHEMA, type Reference } from './references'

type AnswerInput = Omit<Answer, 'at'>

export const ANSWER_TOOL: McpTool = {
  name: 'answer',
  description:
    "Your answer to the developer's question: markdown text, and what it points at. Refer to each reference in the text as [1], [2], in the order you list them. Call it once, when you're done.",
  inputSchema: {
    type: 'object',
    properties: {
      text: { type: 'string', minLength: 1 },
      references: REFERENCES_SCHEMA,
    },
    required: ['text'],
  },
}

export function parseAnswer(args: unknown): { ok: true; answer: AnswerInput } | { ok: false; error: string } {
  const input = fieldsOf(args)
  const text = typeof input.text === 'string' ? input.text : ''
  const errors = text === '' ? ['text is missing: write your answer in markdown.'] : []
  const { references, errors: referenceErrors } = parseReferences(input.references)
  errors.push(...referenceErrors)

  if (errors.length > 0) return { ok: false, error: errors.join('\n') }

  return { ok: true, answer: { text, references } }
}

/** What GitHub's readers know a comment and an item by. Null for one that's gone. */
export interface GitHubNames {
  urlOf: (threadKey: string) => string | null
  titleOf: (itemKey: string) => string | null
}

/** A reference as GitHub's readers can follow it, in markdown. */
function placeOf(reference: Reference, { urlOf, titleOf }: GitHubNames): string | null {
  switch (reference.kind) {
    case 'lines':
      return placeOfLines(reference)
    case 'file':
      return `\`${reference.path}\``
    case 'comment':
      return urlOf(reference.threadKey)
    case 'item':
      return titleOf(reference.itemKey)
  }
}

/** The answer as the agent wrote it, with what its `[n]` markers point at listed under it, for GitHub. */
export function answerForGitHub({ text, references }: AnswerInput, names: GitHubNames): string {
  const places = references.flatMap((reference, index) => {
    const place = placeOf(reference, names)
    return place ? [`[${index + 1}] ${place}`] : []
  })

  return places.length > 0 ? `${text}\n\n${places.join('\n')}` : text
}
