import { describe, expect, it } from 'vitest'
import { checkRegion, parseRegions, type RegionInput, type RegionSource } from './regions'

const lines = Array.from({ length: 100 }, (_, i) => `line ${i + 1}`)
const source = (over: Partial<RegionSource> = {}): RegionSource => ({
  text: lines.join('\n'),
  commit: 'abc',
  changed: new Set(),
  ...over,
})
const input = (over: Partial<RegionInput> = {}): RegionInput => ({
  path: 'a.ts',
  at: 'head',
  start: 10,
  end: 12,
  firstLine: 'line 10',
  role: 'why',
  ...over,
})

describe('checkRegion', () => {
  it('accepts a matching region', () => {
    expect(checkRegion(input({ firstLine: '  line 10 ' }), source())).toEqual({
      ok: true,
      region: { ...input({ firstLine: '  line 10 ' }), commit: 'abc', changed: false },
      note: null,
    })
  })

  it('marks it changed when the PR changes a line in it', () => {
    const result = checkRegion(input(), source({ changed: new Set([11]) }))

    expect(result).toMatchObject({ ok: true, region: { changed: true } })
  })

  it('corrects a first line off by a few', () => {
    const result = checkRegion(input({ firstLine: 'line 14' }), source())

    expect(result).toMatchObject({
      ok: true,
      region: { start: 14, end: 16 },
      note: 'firstLine of `a.ts` is at 14, not 10: corrected.',
    })
  })

  it("refuses a first line it can't find", () => {
    expect(checkRegion(input({ firstLine: 'nope' }), source())).toEqual({
      ok: false,
      error: "Line 10 of `a.ts` at head is `line 10`, and `nope` isn't within 30 lines of it.",
    })
  })

  it('refuses a first line found twice', () => {
    const text = lines.map((l, i) => (i === 11 || i === 14 ? 'x' : l)).join('\n')

    expect(checkRegion(input({ firstLine: 'x' }), source({ text }))).toEqual({
      ok: false,
      error: 'Line 10 of `a.ts` at head is `line 10`, and `x` is on more than one line within 30 lines of it.',
    })
  })

  it('refuses a file missing at that version', () => {
    expect(checkRegion(input({ at: 'base' }), source({ text: null }))).toEqual({
      ok: false,
      error: "`a.ts` doesn't exist at base.",
    })
  })

  it('refuses a binary file', () => {
    expect(checkRegion(input({ start: 1, end: 1, firstLine: 'PNG' }), source({ text: 'PNG\0\0\n' }))).toEqual({
      ok: false,
      error: '`a.ts` is binary; point at text files.',
    })
  })

  it('refuses lines outside the file', () => {
    expect(checkRegion(input({ start: 98, end: 103, firstLine: 'line 98' }), source())).toEqual({
      ok: false,
      error: "Lines 98–103 aren't all in `a.ts` at head, which has 100 lines.",
    })
  })

  it('refuses a correction that leaves the file', () => {
    const result = checkRegion(input({ start: 90, end: 99, firstLine: 'line 95' }), source())

    expect(result).toMatchObject({ ok: false, error: expect.stringContaining("aren't all in") as string })
  })

  it('refuses a long region', () => {
    expect(checkRegion(input({ start: 1, end: 81, firstLine: 'line 1' }), source())).toEqual({
      ok: false,
      error: 'Lines 1–81 are 81 lines; a region is at most 80. Point at the lines that matter.',
    })
  })
})

describe('parseRegions', () => {
  it('names the field', () => {
    const parsed = parseRegions([{}], 'evidence', { min: 1, max: 8 })

    expect(parsed.errors[0]).toMatch(/^evidence\[0\]\.path is missing\./)
  })
})
