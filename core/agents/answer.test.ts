import { describe, expect, it } from 'vitest'
import { answerReply, checkAnswer, parseAnswer, type AnswerInput } from './answer'
import type { RegionInput } from './regions'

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
