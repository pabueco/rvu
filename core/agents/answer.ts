import type { McpTool, ToolReply } from './mcp'
import { pathWithLines } from '../domain/codeLocation'
import { checkRegion, type Region, type RegionInput, type RegionSource, type Version } from './regions'

export interface AnswerInput {
  text: string
  regions: RegionInput[]
}

const MAX_TEXT = 2000
const MAX_REGIONS = 8
const MAX_ROLE = 80
const MAX_FIRST_LINE = 400

export const ANSWER_TOOL: McpTool = {
  name: 'answer',
  description:
    "Your answer to the developer's question: markdown text, and the code it points at. Refer to regions in the text as [1], [2], in the order you list them. Call it once, when you're done.",
  inputSchema: {
    type: 'object',
    properties: {
      text: { type: 'string', minLength: 1, maxLength: MAX_TEXT },
      regions: {
        type: 'array',
        maxItems: MAX_REGIONS,
        items: {
          type: 'object',
          properties: {
            path: { type: 'string' },
            at: { type: 'string', enum: ['base', 'head'] },
            start: { type: 'integer', minimum: 1 },
            end: { type: 'integer', minimum: 1 },
            firstLine: { type: 'string', minLength: 1, maxLength: MAX_FIRST_LINE },
            role: {
              type: 'string',
              minLength: 1,
              maxLength: MAX_ROLE,
              description: 'Why this code is involved, in a few words',
            },
          },
          required: ['path', 'at', 'start', 'end', 'firstLine', 'role'],
        },
      },
    },
    required: ['text', 'regions'],
  },
}

export function parseAnswer(args: unknown): { ok: true; answer: AnswerInput } | { ok: false; error: string } {
  const input = fieldsOf(args)
  const text = typeof input.text === 'string' ? input.text : ''
  const errors = textErrors(text)
  const regions: RegionInput[] = []

  if (!Array.isArray(input.regions)) {
    errors.push('regions is missing: list the code the answer points at, or an empty array.')
  } else if (input.regions.length > MAX_REGIONS) {
    errors.push(`regions has ${input.regions.length} entries; at most ${MAX_REGIONS}.`)
  } else {
    input.regions.forEach((value: unknown, index) => {
      const parsed = parseRegion(value, index)
      if (parsed.ok) regions.push(parsed.region)
      else errors.push(...parsed.errors)
    })
  }

  if (errors.length > 0) return { ok: false, error: errors.join('\n') }

  return { ok: true, answer: { text, regions } }
}

export function checkAnswer(
  answer: AnswerInput,
  sourceOf: (path: string, at: Version) => RegionSource,
): { ok: true; text: string; regions: Region[]; notes: string[] } | { ok: false; errors: string[] } {
  const checks = answer.regions.map(region => checkRegion(region, sourceOf(region.path, region.at)))

  const errors = checks.flatMap(check => (check.ok ? [] : [check.error]))
  if (errors.length > 0) return { ok: false, errors }

  const accepted = checks.flatMap(check => (check.ok ? [check] : []))

  return {
    ok: true,
    text: answer.text,
    regions: accepted.map(check => check.region),
    notes: accepted.flatMap(check => (check.note ? [check.note] : [])),
  }
}

/** The reply the agent gets: "Answer received." plus notes, or the errors with isError. */
export function answerReply(result: ReturnType<typeof checkAnswer>): ToolReply {
  if (!result.ok) return { text: result.errors.join('\n'), isError: true }

  return { text: ['Answer received.', ...result.notes].join('\n'), isError: false }
}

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

const fieldsOf = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {}

function textErrors(text: string): string[] {
  if (text.length === 0) return ['text is missing: write your answer in markdown.']
  if (text.length > MAX_TEXT) return [`text is ${text.length} characters; keep it to ${MAX_TEXT}.`]

  return []
}

const lineNumber = (value: unknown) =>
  typeof value === 'number' && Number.isInteger(value) && value >= 1 ? value : null

/** Built field by field, so nothing else the agent sent is kept. */
function parseRegion(
  value: unknown,
  index: number,
): { ok: true; region: RegionInput } | { ok: false; errors: string[] } {
  const name = `regions[${index}]`
  const fields = fieldsOf(value)
  const path = typeof fields.path === 'string' ? fields.path : ''
  const at = fields.at === 'base' || fields.at === 'head' ? fields.at : null
  const start = lineNumber(fields.start)
  const end = lineNumber(fields.end)
  const firstLine = typeof fields.firstLine === 'string' ? fields.firstLine : ''
  const role = typeof fields.role === 'string' ? fields.role : ''
  const errors: string[] = []

  if (path === '') errors.push(`${name}.path is missing.`)
  if (at === null) errors.push(`${name}.at must be "base" or "head".`)
  if (start === null) errors.push(`${name}.start must be a line number from 1.`)
  if (end === null) errors.push(`${name}.end must be a line number from 1.`)

  if (firstLine === '') {
    errors.push(`${name}.firstLine is missing: copy the region's first line.`)
  } else if (firstLine.length > MAX_FIRST_LINE) {
    errors.push(`${name}.firstLine is ${firstLine.length} characters; keep it to ${MAX_FIRST_LINE}.`)
  }

  if (role === '') {
    errors.push(`${name}.role is missing: say in a few words why the region is involved.`)
  } else if (role.length > MAX_ROLE) {
    errors.push(`${name}.role is ${role.length} characters; keep it to ${MAX_ROLE}.`)
  }

  if (errors.length > 0 || at === null || start === null || end === null) return { ok: false, errors }

  return { ok: true, region: { path, at, start, end, firstLine, role } }
}
