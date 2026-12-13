import { toolReply, type McpTool, type ToolReply } from './mcp'
import { pathWithLines } from '../domain/codeLocation'
import {
  checkRegions,
  fieldsOf,
  parseRegions,
  REGION_SCHEMA,
  type Region,
  type RegionInput,
  type RegionSource,
  type Version,
} from './regions'

export interface AnswerInput {
  text: string
  regions: RegionInput[]
}

const MAX_TEXT = 2000
const MAX_REGIONS = 8

export const ANSWER_TOOL: McpTool = {
  name: 'answer',
  description:
    "Your answer to the developer's question: markdown text, and the code it points at. Refer to regions in the text as [1], [2], in the order you list them. Call it once, when you're done.",
  inputSchema: {
    type: 'object',
    properties: {
      text: { type: 'string', minLength: 1, maxLength: MAX_TEXT },
      regions: { type: 'array', maxItems: MAX_REGIONS, items: REGION_SCHEMA },
    },
    required: ['text', 'regions'],
  },
}

export function parseAnswer(args: unknown): { ok: true; answer: AnswerInput } | { ok: false; error: string } {
  const input = fieldsOf(args)
  const text = typeof input.text === 'string' ? input.text : ''
  const errors = textErrors(text)
  const parsed = parseRegions(input.regions, 'regions', { min: 0, max: MAX_REGIONS })
  errors.push(...parsed.errors)

  if (errors.length > 0) return { ok: false, error: errors.join('\n') }

  return { ok: true, answer: { text, regions: parsed.regions } }
}

export function checkAnswer(
  answer: AnswerInput,
  sourceOf: (path: string, at: Version) => RegionSource,
): { ok: true; text: string; regions: Region[]; notes: string[] } | { ok: false; errors: string[] } {
  const checked = checkRegions(answer.regions, sourceOf)
  if (!checked.ok) return checked

  return { ...checked, text: answer.text }
}

export const answerReply = (result: ReturnType<typeof checkAnswer>): ToolReply => toolReply(result, 'Answer received.')

/** `server/plans.ts:12` in backticks, and " before this PR" for a base region. */
export function placeOfRegion(region: Pick<Region, 'path' | 'at' | 'start' | 'end'>): string {
  const place = `\`${pathWithLines(region.path, { start: region.start, end: region.end })}\``

  return region.at === 'base' ? `${place} before this PR` : place
}

/** The answer as the agent wrote it, with the places its `[n]` markers point at listed under it, for GitHub. */
export function answerForGitHub(answer: { text: string; regions: readonly Region[] }): string {
  if (answer.regions.length === 0) return answer.text

  const places = answer.regions.map((region, index) => `[${index + 1}] ${placeOfRegion(region)}`)

  return `${answer.text}\n\n${places.join('\n')}`
}

function textErrors(text: string): string[] {
  if (text.length === 0) return ['text is missing: write your answer in markdown.']
  if (text.length > MAX_TEXT) return [`text is ${text.length} characters; keep it to ${MAX_TEXT}.`]

  return []
}
