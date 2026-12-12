import type { McpTool } from './mcp'
import { fieldsOf, parseRegion, parseRegions, REGION_SCHEMA, type Region, type RegionInput } from './regions'
import { failed, lengthErrors, textOf, type Parsed } from './reviewTools'

export type PartKind = 'claim' | 'unmentioned' | 'mechanical' | 'tests'
export type FitKind = 'matches' | 'partly' | 'missing'

export const FIT_LABELS: Record<FitKind, string> = {
  matches: 'Matches',
  partly: 'Partly',
  missing: 'Missing',
}

export type Fit = { kind: 'matches' } | { kind: 'partly' | 'missing'; note: string }
export type Mechanical = { kind: 'rename'; from: string; to: string } | { kind: 'imports' | 'formatting' | 'other' }

/** Code that moved: where it was at base and where it is at head. */
export interface Move<R = Region> {
  from: R
  to: R
  note: string
}

interface PartBase<R> {
  id: string
  title: string
  summary: string
  changes: R[]
  moves: Move<R>[]
}

/** One part of a review's map. `R` is RegionInput as the agent sent it, and Region once checked. */
export type Part<R = Region> =
  | (PartBase<R> & { kind: 'claim'; order: number; quote: string; fit: Fit })
  | (PartBase<R> & { kind: 'unmentioned' })
  | (PartBase<R> & { kind: 'mechanical'; mechanical: Mechanical })
  | (PartBase<R> & { kind: 'tests'; covers: string[] })

export type PartInput = Part<RegionInput>

const PART_KINDS: readonly PartKind[] = ['claim', 'unmentioned', 'mechanical', 'tests']
const FIT_KINDS: readonly FitKind[] = ['matches', 'partly', 'missing']
const MECHANICAL_KINDS = ['rename', 'imports', 'formatting', 'other'] as const

const ID_PATTERN = /^p[1-9][0-9]*$/
const MAX_TITLE = 80
const MAX_SUMMARY = 400
const MAX_QUOTE = 300
const MAX_FIT_NOTE = 200
const MAX_RENAMED = 100
const MAX_COVERS = 20
const MAX_CHANGES = 40
const MAX_MOVES = 20
const MAX_MOVE_NOTE = 200

const textSchema = (min: 0 | 1, maxLength: number, description: string) => ({
  type: 'string',
  minLength: min,
  maxLength,
  description,
})

export const REPORT_PART_TOOL: McpTool = {
  name: 'report_part',
  description:
    "Report one part of the PR's map: a claim from the description, a change it doesn't mention, a mechanical edit, or tests. Call it once per part. Reporting an id again replaces that part.",
  inputSchema: {
    type: 'object',
    properties: {
      id: {
        type: 'string',
        pattern: ID_PATTERN.source,
        description: "p1, p2, …: the part's id. Report it again to replace the part.",
      },
      kind: {
        type: 'string',
        enum: PART_KINDS,
        description:
          "claim: a claim from the title or description. unmentioned: a behavior change they don't mention. mechanical: a rename, imports, formatting or another edit that doesn't change behavior. tests: test files and fixtures.",
      },
      title: textSchema(1, MAX_TITLE, "What it does, in the code's terms, under 70 characters."),
      summary: textSchema(0, MAX_SUMMARY, "At most two sentences, with what the code doesn't show at a glance."),
      order: { type: 'integer', minimum: 1, description: 'Claims: where the description makes the claim, from 1.' },
      quote: textSchema(
        1,
        MAX_QUOTE,
        'Claims: the claim, word for word from the title or description, shortened with … if long.',
      ),
      fit: { type: 'string', enum: FIT_KINDS, description: 'Claims: whether the code does what the claim says.' },
      fitNote: textSchema(1, MAX_FIT_NOTE, "Claims that fit partly or are missing: what's missing, in one sentence."),
      mechanical: { type: 'string', enum: MECHANICAL_KINDS, description: 'Mechanical parts: which kind of edit.' },
      renamedFrom: textSchema(1, MAX_RENAMED, 'Renames: the old name and the new one.'),
      renamedTo: textSchema(1, MAX_RENAMED, 'Renames: the old name and the new one.'),
      covers: {
        type: 'array',
        maxItems: MAX_COVERS,
        items: { type: 'string' },
        description: 'Tests: the ids of the parts they test.',
      },
      changes: {
        type: 'array',
        maxItems: MAX_CHANGES,
        items: REGION_SCHEMA,
        description: 'The changed lines that belong to this part, as regions. Moved lines go in moves instead.',
      },
      moves: {
        type: 'array',
        maxItems: MAX_MOVES,
        description: 'Code that moved: where it was at base (from) and where it is at head (to).',
        items: {
          type: 'object',
          properties: {
            from: REGION_SCHEMA,
            to: REGION_SCHEMA,
            note: textSchema(0, MAX_MOVE_NOTE, 'Only when lines changed on the way change behavior: how.'),
          },
          required: ['from', 'to'],
        },
      },
    },
    required: ['id', 'kind', 'title', 'changes'],
  },
}

export const MAP_DONE_TOOL: McpTool = {
  name: 'map_done',
  description: 'Call when every part is reported. rvu answers with the changed lines no part covers yet.',
  inputSchema: { type: 'object', properties: {} },
}

export function parsePart(args: unknown): Parsed<PartInput> {
  const input = fieldsOf(args)
  const id = textOf(input.id)
  const kind = PART_KINDS.find(candidate => candidate === input.kind)
  const title = textOf(input.title)
  const summary = textOf(input.summary)
  const changes = parseRegions(input.changes, 'changes', { min: 0, max: MAX_CHANGES })
  const moves = parseMoves(input.moves)
  const errors: string[] = []

  if (!ID_PATTERN.test(id)) errors.push('id must be p followed by a number, like p1.')
  if (!kind) errors.push('kind must be "claim", "unmentioned", "mechanical" or "tests".')
  errors.push(...lengthErrors('title', title, MAX_TITLE, "say what it does in the code's terms"))
  errors.push(...lengthErrors('summary', summary, MAX_SUMMARY, null))
  errors.push(...changes.errors, ...moves.errors)

  const base = { id, title, summary, changes: changes.regions, moves: moves.moves }
  const specific = kind ? parseKindFields(kind, input, base) : null
  if (specific) errors.push(...specific.errors)

  // Skipped while the regions themselves are wrong, so one mistake gives one error.
  const noCode =
    specific?.part && changes.errors.length === 0 && moves.errors.length === 0 ? codeError(specific.part) : null
  if (noCode) errors.push(noCode)

  if (errors.length > 0 || !specific?.part) return failed(errors)

  return { ok: true, value: specific.part }
}

type Base = PartBase<RegionInput>
type KindFields = { part: PartInput | null; errors: string[] }

function parseKindFields(kind: PartKind, input: Record<string, unknown>, base: Base): KindFields {
  switch (kind) {
    case 'claim':
      return parseClaim(input, base)
    case 'unmentioned':
      return { part: { ...base, kind }, errors: [] }
    case 'mechanical':
      return parseMechanical(input, base)
    case 'tests':
      return parseTests(input, base)
  }
}

function parseClaim(input: Record<string, unknown>, base: Base): KindFields {
  const order =
    typeof input.order === 'number' && Number.isInteger(input.order) && input.order >= 1 ? input.order : null
  const quote = textOf(input.quote)
  const fitKind = FIT_KINDS.find(candidate => candidate === input.fit)
  const fitNote = textOf(input.fitNote)
  const errors: string[] = []

  if (order === null) errors.push('order must be a whole number from 1: where the description makes the claim.')
  errors.push(...lengthErrors('quote', quote, MAX_QUOTE, 'a claim quotes the description word for word'))

  if (!fitKind) {
    errors.push('fit must be "matches", "partly" or "missing".')
  } else if (fitKind !== 'matches') {
    errors.push(...lengthErrors('fitNote', fitNote, MAX_FIT_NOTE, "say in one sentence what's missing"))
  }

  if (errors.length > 0 || order === null || !fitKind) return { part: null, errors }

  const fit: Fit = fitKind === 'matches' ? { kind: 'matches' } : { kind: fitKind, note: fitNote }

  return { part: { ...base, kind: 'claim', order, quote, fit }, errors: [] }
}

function parseMechanical(input: Record<string, unknown>, base: Base): KindFields {
  const kind = MECHANICAL_KINDS.find(candidate => candidate === input.mechanical)
  if (!kind) return { part: null, errors: ['mechanical must be "rename", "imports", "formatting" or "other".'] }
  if (kind !== 'rename') return { part: { ...base, kind: 'mechanical', mechanical: { kind } }, errors: [] }

  const from = textOf(input.renamedFrom)
  const to = textOf(input.renamedTo)
  if (from.trim() === '' || to.trim() === '') {
    return {
      part: null,
      errors: ['renamedFrom and renamedTo are missing: a rename names the old name and the new one.'],
    }
  }

  const errors = [
    ...lengthErrors('renamedFrom', from, MAX_RENAMED, null),
    ...lengthErrors('renamedTo', to, MAX_RENAMED, null),
  ]
  if (errors.length > 0) return { part: null, errors }

  return { part: { ...base, kind: 'mechanical', mechanical: { kind, from, to } }, errors: [] }
}

function parseTests(input: Record<string, unknown>, base: Base): KindFields {
  const covers = input.covers ?? []

  if (!Array.isArray(covers) || covers.some(entry => typeof entry !== 'string')) {
    return { part: null, errors: ['covers must be a list of part ids.'] }
  }

  if (covers.length > MAX_COVERS) {
    return { part: null, errors: [`covers has ${covers.length} entries; at most ${MAX_COVERS}.`] }
  }

  return { part: { ...base, kind: 'tests', covers: covers as string[] }, errors: [] }
}

/** Every part but a missing claim points at some code: a claim the code doesn't do has nothing to point at. */
function codeError(part: PartInput): string | null {
  if (part.changes.length > 0 || part.moves.length > 0) return null
  if (part.kind === 'claim' && part.fit.kind === 'missing') return null

  return `${part.id} has no changes or moves: point at the lines that belong to it.`
}

function parseMoves(value: unknown): { moves: Move<RegionInput>[]; errors: string[] } {
  if (value === undefined) return { moves: [], errors: [] }
  if (!Array.isArray(value)) return { moves: [], errors: ['moves must be a list.'] }
  if (value.length > MAX_MOVES) {
    return { moves: [], errors: [`moves has ${value.length} entries; at most ${MAX_MOVES}.`] }
  }

  const moves: Move<RegionInput>[] = []
  const errors: string[] = []

  value.forEach((entry: unknown, index) => {
    const name = `moves[${index}]`
    const fields = fieldsOf(entry)
    const from = parseRegion(fields.from, `${name}.from`)
    const to = parseRegion(fields.to, `${name}.to`)
    const note = textOf(fields.note)

    if (!from.ok) errors.push(...from.errors)
    if (!to.ok) errors.push(...to.errors)
    errors.push(...lengthErrors(`${name}.note`, note, MAX_MOVE_NOTE, null))

    if (from.ok && to.ok) moves.push({ from: from.region, to: to.region, note })
  })

  return { moves, errors }
}
