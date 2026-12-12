import { describe, expect, it } from 'vitest'
import { answerForGitHub, answerReply, checkAnswer, parseAnswer, type AnswerInput } from './answer'
import type { Region, RegionInput } from './regions'

const region: RegionInput = { path: 'a.ts', at: 'head', start: 1, end: 2, firstLine: 'l1', role: 'why' }

describe('parseAnswer', () => {
  it('accepts a valid answer', () => {
    expect(parseAnswer({ text: 'hi [1]', regions: [region] })).toEqual({
      ok: true,
      answer: { text: 'hi [1]', regions: [region] },
    })
  })

  it('names each problem', () => {
    const tooLong = parseAnswer({ text: 'x'.repeat(2001), regions: [] })
    const tooMany = parseAnswer({ text: 'x', regions: Array.from({ length: 9 }, () => region) })
    const noRole = parseAnswer({ text: 'x', regions: [{ ...region, role: undefined }] })
    const zero = parseAnswer({ text: 'x', regions: [{ ...region, start: 0 }] })

    expect(tooLong).toEqual({ ok: false, error: 'text is 2001 characters; keep it to 2000.' })
    expect(tooMany).toEqual({ ok: false, error: 'regions has 9 entries; at most 8.' })
    expect(noRole).toEqual({
      ok: false,
      error: 'regions[0].role is missing: say in a few words why the region is involved.',
    })
    expect(zero).toEqual({ ok: false, error: 'regions[0].start must be a line number from 1.' })
  })

  it("keeps only a region's own fields", () => {
    const parsed = parseAnswer({ text: 'hi [1]', regions: [{ ...region, commit: 'c', changed: true, note: 'x' }] })

    expect(parsed).toEqual({ ok: true, answer: { text: 'hi [1]', regions: [region] } })
  })
})

describe('checkAnswer', () => {
  const answer: AnswerInput = { text: 'hi', regions: [region, { ...region, path: 'b.ts' }] }
  const source = (text: string | null) => ({ text, commit: 'c', changed: new Set<number>() })

  it("collects every region's error", () => {
    const result = checkAnswer(answer, () => source(null))

    expect(result).toEqual({
      ok: false,
      errors: ["`a.ts` doesn't exist at head.", "`b.ts` doesn't exist at head."],
    })
  })

  it('returns the regions with their notes when all are fine', () => {
    const result = checkAnswer(answer, () => source('l1\nl2\nl3'))

    expect(result).toMatchObject({ ok: true, text: 'hi', notes: [] })
  })
})

describe('answerReply', () => {
  it('says what was corrected', () => {
    const note = 'firstLine of `a.ts` is at 14, not 10: corrected.'

    expect(answerReply({ ok: true, text: 't', regions: [], notes: [note] })).toEqual({
      text: `Answer received.\n${note}`,
      isError: false,
    })
  })

  it('gives the errors when refused', () => {
    expect(answerReply({ ok: false, errors: ['one', 'two'] })).toEqual({ text: 'one\ntwo', isError: true })
  })
})

describe('answerForGitHub', () => {
  const regions: Region[] = [
    { ...region, path: 'server/plans.ts', start: 12, end: 12, commit: 'c', changed: false },
    { ...region, path: 'lib/csv.ts', at: 'base', start: 5, end: 7, commit: 'c', changed: false },
  ]
  const forGitHub = (text: string) => answerForGitHub({ text, regions })

  it('turns a marker into its place', () => {
    expect(forGitHub('It is fine [1].')).toBe('It is fine (`server/plans.ts:12`).')
  })

  it('turns a run of markers into one list', () => {
    const both = 'Both (`server/plans.ts:12`, `lib/csv.ts:5-7` before this PR).'

    expect(forGitHub('Both [1][2].')).toBe(both)
    expect(forGitHub('Both [1], [2].')).toBe(both)
  })

  it('keeps the space before a run to one', () => {
    expect(forGitHub('fine  [1]')).toBe('fine (`server/plans.ts:12`)')
  })

  it('keeps the line break before a marker that opens a line', () => {
    expect(forGitHub('Done.\n\n[1] more')).toBe('Done.\n\n(`server/plans.ts:12`) more')
    expect(forGitHub('[1] first')).toBe('(`server/plans.ts:12`) first')
  })

  it("leaves brackets that aren't markers alone", () => {
    const untouched = [
      '`rows[1]` is the header',
      '```\na[1]\n```',
      '[1](https://x.test)',
      '[text][1]',
      'see [3]',
    ]

    for (const text of untouched) expect(forGitHub(text)).toBe(text)
  })
})
