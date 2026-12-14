import { plural } from '../domain/words'

export type Version = 'base' | 'head'

export interface RegionInput {
  path: string
  at: Version
  start: number
  end: number
  firstLine: string
  role: string
}

export interface Region extends RegionInput {
  commit: string
  changed: boolean
}

/** What a region is checked against: the file's text at its version, and the PR's changed lines in it. */
export interface RegionSource {
  text: string | null
  commit: string
  changed: ReadonlySet<number>
}

export type RegionCheck = { ok: true; region: Region } | { ok: false; error: string }

/** A snippet shows the whole region, so it stays short. */
export const MAX_REGION_LINES = 80

const squash = (line: string) => line.replace(/\s+/g, '')

export function checkRegion(input: RegionInput, source: RegionSource): RegionCheck {
  const { path, at, start, end } = input
  if (source.text === null) return refuse(`\`${path}\` doesn't exist at ${at}.`)
  if (source.text.includes('\0')) return refuse(`\`${path}\` is binary; point at text files.`)

  const length = end - start + 1
  if (length > MAX_REGION_LINES) {
    return refuse(
      `Lines ${start}–${end} are ${length} lines; a region is at most ${MAX_REGION_LINES}. Point at the lines that matter.`,
    )
  }

  const lines = source.text.replace(/\n$/, '').split('\n')
  if (!isInside(lines, start, end)) return refuse(outsideError(input, lines.length))

  const there = lines[start - 1] ?? ''
  if (squash(there) !== squash(input.firstLine)) {
    return refuse(`Line ${start} of \`${path}\` at ${at} is \`${there.trim()}\`, not \`${input.firstLine.trim()}\`.`)
  }

  return accept(input, source)
}

const refuse = (error: string): RegionCheck => ({ ok: false, error })

function accept(input: RegionInput, source: RegionSource): RegionCheck {
  let changed = false
  for (let line = input.start; line <= input.end; line++) changed ||= source.changed.has(line)

  return { ok: true, region: { ...input, commit: source.commit, changed } }
}

const isInside = (lines: string[], start: number, end: number) => start >= 1 && end >= start && end <= lines.length

const outsideError = ({ path, at, start, end }: RegionInput, lineCount: number) =>
  `Lines ${start}–${end} aren't all in \`${path}\` at ${at}, which has ${lineCount} lines.`

/** The schema of one entry in a tool's `regions`. */
export const REGION_SCHEMA = {
  type: 'object',
  properties: {
    path: { type: 'string' },
    at: { type: 'string', enum: ['base', 'head'] },
    start: { type: 'integer', minimum: 1 },
    end: { type: 'integer', minimum: 1 },
    firstLine: { type: 'string', minLength: 1 },
    role: {
      type: 'string',
      minLength: 1,
      description: 'Why this code is involved, in a few words',
    },
  },
  required: ['path', 'at', 'start', 'end', 'firstLine', 'role'],
}

export const fieldsOf = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {}

/** The regions a tool call lists, and what's wrong with them. `field` names the list in the errors. */
export function parseRegions(
  value: unknown,
  field: string,
  limits: { min: number; max?: number },
): { regions: RegionInput[]; errors: string[] } {
  if (!Array.isArray(value)) return { regions: [], errors: [`${field} is missing: list the code it points at.`] }

  if (limits.max !== undefined && value.length > limits.max) {
    return { regions: [], errors: [`${field} has ${value.length} entries; at most ${limits.max}.`] }
  }

  if (value.length < limits.min) {
    return {
      regions: [],
      errors: [`${field} needs at least ${plural(limits.min, 'entry', 'entries')}: list the code it points at.`],
    }
  }

  const regions: RegionInput[] = []
  const errors: string[] = []
  value.forEach((entry: unknown, index) => {
    const parsed = parseRegion(entry, `${field}[${index}]`)
    if (parsed.ok) regions.push(parsed.region)
    else errors.push(...parsed.errors)
  })

  return { regions, errors }
}

export function checkRegions(
  regions: readonly RegionInput[],
  sourceOf: (path: string, at: Version) => RegionSource,
): { ok: true; regions: Region[] } | { ok: false; errors: string[] } {
  const checks = regions.map(region => checkRegion(region, sourceOf(region.path, region.at)))

  const errors = checks.flatMap(check => (check.ok ? [] : [check.error]))
  if (errors.length > 0) return { ok: false, errors }

  return { ok: true, regions: checks.flatMap(check => (check.ok ? [check.region] : [])) }
}

const lineNumber = (value: unknown) =>
  typeof value === 'number' && Number.isInteger(value) && value >= 1 ? value : null

/** Built field by field, so nothing else the agent sent is kept. */
export function parseRegion(
  value: unknown,
  name: string,
): { ok: true; region: RegionInput } | { ok: false; errors: string[] } {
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

  if (firstLine === '') errors.push(`${name}.firstLine is missing: copy the region's first line.`)
  if (role === '') errors.push(`${name}.role is missing: say in a few words why the region is involved.`)

  if (errors.length > 0 || at === null || start === null || end === null) return { ok: false, errors }

  return { ok: true, region: { path, at, start, end, firstLine, role } }
}
