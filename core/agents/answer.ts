import type { McpTool, ToolReply } from './mcp'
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
            role: { type: 'string', minLength: 1, maxLength: MAX_ROLE, description: 'Why this code is involved, in a few words' },
          },
          required: ['path', 'at', 'start', 'end', 'firstLine', 'role'],
        },
      },
    },
    required: ['text', 'regions'],
  },
}

export function parseAnswer(args: unknown): { ok: true; answer: AnswerInput } | { ok: false; error: string } {
  const input = (typeof args === 'object' && args !== null ? args : {}) as Record<string, unknown>
  const errors = textErrors(input.text)

  if (!Array.isArray(input.regions)) {
    errors.push('regions is missing: list the code the answer points at, or an empty array.')
  } else if (input.regions.length > MAX_REGIONS) {
    errors.push(`regions has ${input.regions.length} entries; at most ${MAX_REGIONS}.`)
  } else {
    input.regions.forEach((region, index) => errors.push(...regionErrors(region, index)))
  }

  if (errors.length > 0) return { ok: false, error: errors.join('\n') }

  return { ok: true, answer: { text: input.text as string, regions: input.regions as RegionInput[] } }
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

function textErrors(text: unknown): string[] {
  if (typeof text !== 'string' || text.length === 0) return ['text is missing: write your answer in markdown.']
  if (text.length > MAX_TEXT) return [`text is ${text.length} characters; keep it to ${MAX_TEXT}.`]

  return []
}

function regionErrors(region: unknown, index: number): string[] {
  const at = `regions[${index}]`
  const fields = (typeof region === 'object' && region !== null ? region : {}) as Record<string, unknown>
  const errors: string[] = []

  if (typeof fields.path !== 'string' || fields.path === '') errors.push(`${at}.path is missing.`)
  if (fields.at !== 'base' && fields.at !== 'head') errors.push(`${at}.at must be "base" or "head".`)

  for (const key of ['start', 'end']) {
    const line = fields[key]
    if (!Number.isInteger(line) || (line as number) < 1) errors.push(`${at}.${key} must be a line number from 1.`)
  }

  if (typeof fields.firstLine !== 'string' || fields.firstLine === '') {
    errors.push(`${at}.firstLine is missing: copy the region's first line.`)
  } else if (fields.firstLine.length > MAX_FIRST_LINE) {
    errors.push(`${at}.firstLine is ${fields.firstLine.length} characters; keep it to ${MAX_FIRST_LINE}.`)
  }

  if (typeof fields.role !== 'string' || fields.role === '') {
    errors.push(`${at}.role is missing: say in a few words why the region is involved.`)
  } else if (fields.role.length > MAX_ROLE) {
    errors.push(`${at}.role is ${fields.role.length} characters; keep it to ${MAX_ROLE}.`)
  }

  return errors
}
