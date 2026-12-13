import { describe, expect, it } from 'vitest'
import { MAP_DONE_TOOL, parsePart, REPORT_PART_TOOL } from './parts'
import type { RegionInput } from './regions'

const region: RegionInput = {
  path: 'a.ts',
  at: 'head',
  start: 3,
  end: 3,
  firstLine: 'const answer = 42',
  role: 'The change',
}
const claim = {
  id: 'p1',
  kind: 'claim',
  order: 1,
  title: 'Changes the answer',
  quote: 'Fix login',
  fit: 'matches',
  changes: [region],
}

const errorOf = (args: Record<string, unknown>) => {
  const parsed = parsePart(args)

  return parsed.ok ? null : parsed.error
}

describe('parsePart', () => {
  it('reads a claim', () => {
    expect(parsePart(claim)).toEqual({
      ok: true,
      value: {
        id: 'p1',
        kind: 'claim',
        order: 1,
        title: 'Changes the answer',
        summary: '',
        quote: 'Fix login',
        fit: { kind: 'matches' },
        changes: [region],
        moves: [],
      },
    })
  })

  it("keeps a fitNote only when the claim doesn't fully match", () => {
    const partly = parsePart({ ...claim, fit: 'partly', fitNote: 'JSON exports have no limit' })
    expect(partly.ok && partly.value.kind === 'claim' && partly.value.fit).toEqual({
      kind: 'partly',
      note: 'JSON exports have no limit',
    })

    const matches = parsePart({ ...claim, fitNote: 'ignored' })
    expect(matches.ok && matches.value.kind === 'claim' && matches.value.fit).toEqual({ kind: 'matches' })
  })

  it('reads moves, mechanical parts and tests', () => {
    const move = { from: { ...region, at: 'base' }, to: region, note: 'renamed on the way' }
    const moved = parsePart({ ...claim, moves: [move] })
    expect(moved.ok && moved.value.moves).toEqual([move])

    const rename = parsePart({
      id: 'p2',
      kind: 'mechanical',
      title: 'Renames it',
      mechanical: 'rename',
      renamedFrom: 'a',
      renamedTo: 'b',
      changes: [region],
    })
    expect(rename.ok && rename.value).toMatchObject({ mechanical: { kind: 'rename', from: 'a', to: 'b' } })

    const tests = parsePart({ id: 'p3', kind: 'tests', title: 'Tests', covers: ['p1'], changes: [region] })
    expect(tests.ok && tests.value).toMatchObject({ kind: 'tests', covers: ['p1'] })
  })

  it('names each problem', () => {
    expect(errorOf({ ...claim, id: 'part1' })).toBe('id must be p followed by a number, like p1.')
    expect(errorOf({ ...claim, title: ' ' })).toBe("title is missing: say what it does in the code's terms.")
    expect(errorOf({ ...claim, quote: undefined })).toBe(
      'quote is missing: a claim quotes the description word for word.',
    )
    expect(errorOf({ ...claim, fit: 'mostly' })).toBe('fit must be "matches", "partly" or "missing".')
    expect(errorOf({ ...claim, fit: 'partly' })).toBe("fitNote is missing: say in one sentence what's missing.")
    expect(errorOf({ ...claim, changes: undefined })).toBe('changes is missing: list the code it points at.')

    const mechanical = { id: 'p2', kind: 'mechanical', title: 'Renames it', changes: [region] }
    expect(errorOf({ ...mechanical, mechanical: 'typo' })).toBe(
      'mechanical must be "rename", "imports", "formatting" or "other".',
    )
    expect(errorOf({ ...mechanical, mechanical: 'rename' })).toBe(
      'renamedFrom and renamedTo are missing: a rename names the old name and the new one.',
    )

    const tests = { id: 'p3', kind: 'tests', title: 'Tests', changes: [region] }
    expect(errorOf({ ...tests, covers: 'p1' })).toBe('covers must be a list of part ids.')

    expect(errorOf({ ...claim, changes: [] })).toBe('p1 has no changes or moves: point at the lines that belong to it.')
    expect(errorOf({ ...claim, moves: [{ from: region, note: '' }] })).toMatch(/^moves\[0\]\.to/)
  })

  it('gives one error for a bad move, not two', () => {
    const error = errorOf({ ...claim, changes: [], moves: [{ from: region, note: '' }] })

    expect(error?.split('\n').every(line => line.startsWith('moves[0].to'))).toBe(true)
  })

  it('needs no code for a missing claim', () => {
    const parsed = parsePart({ ...claim, fit: 'missing', fitNote: 'nothing reports progress', changes: [] })

    expect(parsed.ok).toBe(true)
  })
})

describe('the tools', () => {
  it("describe report_part's shape", () => {
    const schema = REPORT_PART_TOOL.inputSchema as {
      required: string[]
      properties: { kind: { enum: string[] }; moves: { items: { required: string[] } } }
    }

    expect(schema.required).toEqual(['id', 'kind', 'title', 'changes'])
    expect(schema.properties.kind.enum).toEqual(['claim', 'unmentioned', 'mechanical', 'tests'])
    expect(schema.properties.moves.items.required).toEqual(['from', 'to'])
  })

  it('has map_done take nothing', () => {
    expect(MAP_DONE_TOOL.inputSchema).toEqual({ type: 'object', properties: {} })
  })
})
