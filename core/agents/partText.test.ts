import { describe, expect, it } from 'vitest'
import { region } from '../testing/builders'
import type { Part } from './parts'
import { partForAgent } from './partText'

const pr = { number: 214 }

/** Board S3's claim: the helpers moved as they were but for the BOM line, with the line that changed. */
const movesHelpers: Part = {
  id: 'p2',
  kind: 'claim',
  order: 2,
  title: 'Moves the CSV helpers to lib/csv.ts',
  summary: 'csvHeader, quote and toCsvLine move from server/export.ts as they were, apart from one line.',
  quote: 'Moved the CSV helpers into lib/csv.ts so the admin report can reuse them.',
  fit: { kind: 'partly', note: 'the BOM line changed on the way.' },
  changes: [region({ path: 'lib/csv.ts', start: 60, end: 62 })],
  moves: [
    {
      from: region({ path: 'server/export.ts', at: 'base', start: 40, end: 97 }),
      to: region({ path: 'lib/csv.ts', start: 1, end: 58 }),
      note: 'drops the BOM',
    },
  ],
}

const bare = { id: 'p1', title: 'Moves the CSV helpers', summary: '', changes: [], moves: [] }

const dropsBom: Part = { ...bare, id: 'p3', kind: 'unmentioned', title: 'Drops the BOM' }

const review = { head: '4f2a1c9aaaa', own: false, parts: [movesHelpers, dropsBom] }

/** The line under the header: what kind of part it is. */
const secondLine = (part: Part) => partForAgent(part, review, pr).split('\n\n')[1]

describe('partForAgent', () => {
  it('is the claim, how well it fits, the summary, then its changes and moves', () => {
    expect(partForAgent(movesHelpers, review, pr))
      .toBe(`Part: Moves the CSV helpers to lib/csv.ts (PR #214, mapped at 4f2a1c9)

From the description: "Moved the CSV helpers into lib/csv.ts so the admin report can reuse them."
Partly: the BOM line changed on the way.

csvHeader, quote and toCsvLine move from server/export.ts as they were, apart from one line.

Changes:
- \`lib/csv.ts:60-62\`
Moves:
- \`server/export.ts:40-97\` before this PR → \`lib/csv.ts:1-58\`: drops the BOM`)
  })

  it('says a matching claim matches', () => {
    const matching: Part = { ...movesHelpers, fit: { kind: 'matches' } }

    expect(partForAgent(matching, review, pr).split('\n')[3]).toBe('Matches.')
  })

  it("says it was mapped in the developer's checkout", () => {
    expect(partForAgent(movesHelpers, { ...review, own: true }, pr).split('\n')[0]).toBe(
      'Part: Moves the CSV helpers to lib/csv.ts (PR #214, mapped in your checkout)',
    )
  })

  it('names what kind of part it is', () => {
    expect(secondLine({ ...bare, kind: 'unmentioned' })).toBe('Not in the description.')
    expect(
      secondLine({ ...bare, kind: 'mechanical', mechanical: { kind: 'rename', from: 'parseRow', to: 'parseLine' } }),
    ).toBe('Mechanical: renames parseRow to parseLine.')
    expect(secondLine({ ...bare, kind: 'tests', covers: [] })).toBe('Tests.')
  })

  it('names the parts tests cover by title, skipping unknown ids', () => {
    expect(secondLine({ ...bare, kind: 'tests', covers: ['p2', 'p9', 'p3'] })).toBe(
      'Tests, for: Moves the CSV helpers to lib/csv.ts, Drops the BOM.',
    )
  })

  it('leaves out empty sections', () => {
    expect(partForAgent({ ...bare, kind: 'unmentioned' }, review, pr)).toBe(
      'Part: Moves the CSV helpers (PR #214, mapped at 4f2a1c9)\n\nNot in the description.',
    )
  })
})
