import type { McpTool, ToolReply } from './mcp'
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
import { toolReply } from './reviewTools'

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

const CODE = /(```[\s\S]*?```|`[^`\n]*`)/
// A run of markers like [1][2] or [1], [2]. Not the label of a link or reference ([x][1], [1](url), [1]: url).
const MARKER_RUN = /(?<!\])([ \t]*)(\[\d+\](?:,?\s*\[\d+\])*)(?![(:])/g

/** The answer's text with each run of region markers turned into the places they point at, for GitHub. */
export function answerForGitHub(answer: { text: string; regions: readonly Region[] }): string {
  const parts = answer.text.split(CODE)

  // Split keeps the code pieces at the odd positions; they stay as written.
  return parts.map((part, index) => (index % 2 === 1 ? part : placesForMarkers(part, answer.regions))).join('')
}

function placesForMarkers(text: string, regions: readonly Region[]): string {
  return text.replace(MARKER_RUN, (run, indent: string, markers: string, offset: number) => {
    const numbers = [...markers.matchAll(/\d+/g)].map(match => Number(match[0]))
    const named = numbers.flatMap(number => regions[number - 1] ?? [])
    if (named.length < numbers.length) return run

    const places = `(${named.map(placeOfRegion).join(', ')})`
    const startsLine = /(^|\n)$/.test(text.slice(0, offset))

    // A marker that opens a line keeps its indent and the line break before it.
    return startsLine ? `${indent}${places}` : ` ${places}`
  })
}

function textErrors(text: string): string[] {
  if (text.length === 0) return ['text is missing: write your answer in markdown.']
  if (text.length > MAX_TEXT) return [`text is ${text.length} characters; keep it to ${MAX_TEXT}.`]

  return []
}
