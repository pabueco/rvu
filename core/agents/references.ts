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

/** An item's reference. Marked, the item shows at it: in the diff, or under the comment. */
export type ItemReference = Reference & { showHere?: true }

/** Lines, or only their file where the lines can't be named. */
export type LinesOrFile = Extract<Reference, { kind: 'lines' | 'file' }>

const REFERENCE_PROPERTIES = {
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
}

const referencesSchema = (properties: Record<string, unknown>): Record<string, unknown> => ({
  type: 'array',
  items: {
    type: 'object',
    description:
      'One of: lines of a file { path, start, end, at }, a whole file { path }, a comment { comment }, or an item { item }.',
    properties,
  },
})

/** The schema of a tool's `references`. */
export const REFERENCES_SCHEMA = referencesSchema(REFERENCE_PROPERTIES)

/** The same for an item's, which can be marked. */
export const ITEM_REFERENCES_SCHEMA = referencesSchema({
  ...REFERENCE_PROPERTIES,
  show_here: {
    type: 'boolean',
    description:
      'Shows the item right at this reference too: in the diff at these lines or on this file, if the PR changes them, or under this comment or item. Without it, the item is only in the report. Set it where the developer should come across the item, usually on one reference. In a report that explains the PR, set it on a third of the items at most: the ones the developer would misread the code without.',
  },
})

export const fieldsOf = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {}

/** Some agents send null or an empty text for what they leave out. */
export const isGiven = (value: unknown) => value !== undefined && value !== null && value !== ''

export const isText = (value: unknown): value is string => typeof value === 'string' && value !== ''

/** Left out is none. Only the shape is checked: it throws what's wrong with it, for the agent to read. */
export function parseReferences(value: unknown): ItemReference[] {
  if (!isGiven(value)) return []
  if (!Array.isArray(value)) throw new Error('references must be a list.')

  return value.map((entry: unknown, index) => {
    const fields = fieldsOf(entry)
    const name = `references[${index}]`
    const reference = parseReference(fields, name)

    return isMarked(fields, name) ? { ...reference, showHere: true } : reference
  })
}

/** What `pick` finds among the marked references, else among all of them. */
export function markedFirst<T>(
  references: readonly ItemReference[],
  pick: (references: readonly ItemReference[]) => T | null,
): T | null {
  return pick(references.filter(({ showHere }) => showHere)) ?? pick(references)
}

const isLineNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 1

function parseReference(fields: Record<string, unknown>, name: string): Reference {
  const { path, comment, item } = fields

  if (isText(path)) {
    const namesLines = isGiven(fields.start) || isGiven(fields.end)
    return namesLines ? parseLines(path, fields, name) : { kind: 'file', path }
  }
  if (isText(comment)) return { kind: 'comment', threadKey: comment }
  if (isText(item)) return { kind: 'item', itemKey: item }

  throw new Error(`${name} needs a path, a comment or an item.`)
}

function parseLines(path: string, fields: Record<string, unknown>, name: string): Reference {
  const { start } = fields
  const end = isGiven(fields.end) ? fields.end : start
  const at = isGiven(fields.at) ? fields.at : 'head'
  if (!isLineNumber(start)) throw new Error(`${name}.start must be a line number from 1.`)
  if (!isLineNumber(end)) throw new Error(`${name}.end must be a line number from 1.`)
  if (at !== 'base' && at !== 'head') throw new Error(`${name}.at must be "base" or "head".`)

  return { kind: 'lines', path, at, start, end }
}

function isMarked(fields: Record<string, unknown>, name: string): boolean {
  const mark = isGiven(fields.show_here) ? fields.show_here : false
  if (typeof mark !== 'boolean') throw new Error(`${name}.show_here must be true or false.`)

  return mark
}

export const pointsAtLines = (references: readonly Reference[]): boolean =>
  references.some(({ kind }) => kind === 'lines')

/** `server/plans.ts:12` in backticks, and " before this PR" for lines at base. */
export function placeOfLines({ path, at, start, end }: CodeLines): string {
  const place = `\`${pathWithLines(path, { start, end })}\``

  return at === 'base' ? `${place} before this PR` : place
}
