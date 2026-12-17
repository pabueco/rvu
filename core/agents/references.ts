import { pathWithLines } from '../domain/codeLocation'

export type Version = 'base' | 'head'

/** The commits an agent read the code at. */
export interface CodeVersion {
  /** The PR's merge base. */
  base: string
  head: string
  /** GitHub doesn't have the head: it's a snapshot of a folder with changes, or has commits that aren't pushed. */
  snapshot: boolean
}

export interface CodeLines {
  path: string
  at: Version
  start: number
  end: number
}

/** The code at some lines: the diff clipped to them if the PR changed any, else the file they're in. */
export type LinesCode = { kind: 'diff'; hunk: string } | { kind: 'file'; text: string }

/** What an agent points at. Lines have no commit of their own: what holds them says which version was read. */
export type Reference =
  | ({ kind: 'lines' } & CodeLines)
  | { kind: 'file'; path: string }
  | { kind: 'comment'; threadKey: string }
  | { kind: 'item'; itemKey: string }

/** Lines, or only their file where the lines can't be named. */
export type LinesOrFile = Extract<Reference, { kind: 'lines' | 'file' }>

/** The schema of a tool's `references`. */
export const REFERENCES_SCHEMA: Record<string, unknown> = {
  type: 'array',
  items: {
    type: 'object',
    description:
      'One of: lines of a file { path, start, end, at }, a whole file { path }, a comment { comment }, or an item { item }.',
    properties: {
      path: { type: 'string', description: "The file's path in the repo" },
      start: { type: 'integer', minimum: 1, description: 'The first line, counted from 1' },
      end: { type: 'integer', minimum: 1, description: 'The last line, included. Left out, it is start' },
      at: {
        type: 'string',
        enum: ['base', 'head'],
        description: 'The version the line numbers are from: base is the merge base. Left out, it is head',
      },
      comment: { type: 'string', description: "A comment thread's id, from list_comments" },
      item: { type: 'string', description: "An item's key, such as i3" },
    },
  },
}

export const fieldsOf = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {}

/** Left out is none. Only the shape is checked. */
export function parseReferences(value: unknown): { references: Reference[]; errors: string[] } {
  const entries = value ?? []
  if (!Array.isArray(entries)) return { references: [], errors: ['references must be a list.'] }

  const references: Reference[] = []
  const errors: string[] = []
  entries.forEach((entry: unknown, index) => {
    const parsed = parseReference(fieldsOf(entry), `references[${index}]`)
    if (parsed.ok) references.push(parsed.reference)
    else errors.push(...parsed.errors)
  })

  return { references, errors }
}

type ParsedReference = { ok: true; reference: Reference } | { ok: false; errors: string[] }

// Some agents send null for what they leave out.
const isGiven = (value: unknown) => value !== undefined && value !== null

const isText = (value: unknown): value is string => typeof value === 'string' && value !== ''

const isLineNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 1

function parseReference(fields: Record<string, unknown>, name: string): ParsedReference {
  const { path, comment, item } = fields

  if (isText(path)) {
    const namesLines = isGiven(fields.start) || isGiven(fields.end)
    return namesLines ? parseLines(path, fields, name) : { ok: true, reference: { kind: 'file', path } }
  }
  if (isText(comment)) return { ok: true, reference: { kind: 'comment', threadKey: comment } }
  if (isText(item)) return { ok: true, reference: { kind: 'item', itemKey: item } }

  return { ok: false, errors: [`${name} needs a path, a comment or an item.`] }
}

function parseLines(path: string, fields: Record<string, unknown>, name: string): ParsedReference {
  const { start } = fields
  const end = fields.end ?? start
  const at = fields.at ?? 'head'
  if (isLineNumber(start) && isLineNumber(end) && (at === 'base' || at === 'head')) {
    return { ok: true, reference: { kind: 'lines', path, at, start, end } }
  }

  const errors: string[] = []
  if (!isLineNumber(start)) errors.push(`${name}.start must be a line number from 1.`)
  else if (!isLineNumber(end)) errors.push(`${name}.end must be a line number from 1.`)
  if (at !== 'base' && at !== 'head') errors.push(`${name}.at must be "base" or "head".`)

  return { ok: false, errors }
}

export const pointsAtLines = (references: readonly Reference[]): boolean =>
  references.some(({ kind }) => kind === 'lines')

/** `server/plans.ts:12` in backticks, and " before this PR" for lines at base. */
export function placeOfLines({ path, at, start, end }: CodeLines): string {
  const place = `\`${pathWithLines(path, { start, end })}\``

  return at === 'base' ? `${place} before this PR` : place
}
