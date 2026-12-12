import { describe, expect, it } from 'vitest'
import type { ThreadView } from '../domain/threadView'
import type { ThreadKind } from '../domain/types'
import type { Region, RegionInput, RegionSource } from './regions'
import {
  checkFindingRegions,
  checkUpdate,
  checkVerdictThread,
  CHECK_THREAD_TOOL,
  FINISH_REVIEW_TOOL,
  UPDATE_FINDING_TOOL,
  parseFinding,
  parseFinish,
  parseUpdate,
  parseVerdict,
  reportFindingTool,
  type UpdateInput,
} from './reviewTools'

const kinds = [
  { name: 'Regression', meaning: 'Worked before, breaks now' },
  { name: 'Bug', meaning: 'Wrong from the start' },
]
const region: RegionInput = { path: 'a.ts', at: 'head', start: 1, end: 2, firstLine: 'x', role: 'why' }
const valid = {
  title: 'Drops the retry',
  kind: 'Regression',
  severity: 'high',
  before: 'It retried.',
  now: 'It gives up.',
  regions: [region],
  howToCheck: 'Read the loop.',
}

describe('parseFinding', () => {
  const error = (over: Record<string, unknown>) => {
    const parsed = parseFinding({ ...valid, ...over }, kinds)

    return parsed.ok ? null : parsed.error
  }

  it('names each problem', () => {
    expect(error({ title: 'x'.repeat(121) })).toBe('title is 121 characters; keep it to 120.')
    expect(error({ kind: 'bugs' })).toBe('kind "bugs" isn\'t one of this review\'s kinds: Regression, Bug.')
    expect(error({ severity: 'urgent' })).toBe('severity must be "high", "medium" or "low".')
    expect(error({ regions: [] })).toBe('regions needs at least 1 entry: list the code it points at.')
    expect(error({ before: undefined })).toBe('before is missing: say what happened at BASE.')
    expect(error({ title: '   ' })).toBe('title is missing: state the problem plainly.')
  })

  it('defaults what may be left out', () => {
    expect(parseFinding(valid, kinds)).toEqual({
      ok: true,
      value: { ...valid, unconfirmed: '', thread: null, sameAs: null },
    })
  })

  it('matches kinds case-insensitively', () => {
    const parsed = parseFinding({ ...valid, kind: ' regression ' }, kinds)

    expect(parsed.ok && parsed.value.kind).toBe('Regression')
  })
})

describe('checkFindingRegions', () => {
  const sourceOf = (changed: boolean[]) => {
    let call = 0
    return (): RegionSource => ({
      text: 'x\ny\n',
      commit: 'c',
      changed: new Set(changed[call++] ? [1] : []),
    })
  }

  it('refuses an unchanged first region', () => {
    const result = checkFindingRegions([region, region], sourceOf([false, true]))

    expect(result).toEqual({
      ok: false,
      errors: [
        "regions[0] isn't changed in this PR. The first region is where a review comment would go: point it at lines the PR changes.",
      ],
    })
  })

  it('allows an unchanged second region', () => {
    const result = checkFindingRegions([region, region], sourceOf([true, false]))

    expect(result.ok && result.regions.map((checked: Region) => checked.changed)).toEqual([true, false])
  })
})

describe('checkUpdate', () => {
  const sections: Record<string, 'to-check' | 'dismissed' | 'addressed' | undefined> = {
    f1: 'to-check',
    f2: 'dismissed',
    f3: 'addressed',
  }
  const sectionOf = (key: string) => sections[key] ?? null
  const update = (over: Partial<UpdateInput>): UpdateInput => ({
    key: 'f1',
    status: 'still_there',
    note: 'why',
    regions: [],
    ...over,
  })

  it('refuses an update that does not fit', () => {
    expect(checkUpdate(update({ key: 'f9' }), sectionOf)).toBe("f9 isn't an earlier finding of this PR.")
    expect(checkUpdate(update({ status: 'worse' }), sectionOf)).toBe(
      'worse is only for findings the developer dismissed.',
    )
    expect(checkUpdate(update({ key: 'f2', status: 'addressed', regions: [region] }), sectionOf)).toBe(
      'f2 was dismissed: use worse only if the PR made it clearly worse, else leave it.',
    )
    expect(checkUpdate(update({ status: 'addressed' }), sectionOf)).toBe(
      'addressed needs the code that fixes it in regions.',
    )
    expect(checkUpdate(update({ key: 'f3' }), sectionOf)).toBe('f3 is addressed already.')
  })

  it('accepts a fitting update', () => {
    expect(checkUpdate(update({ status: 'addressed', regions: [region] }), sectionOf)).toBeNull()
    expect(checkUpdate(update({ key: 'f2', status: 'worse' }), sectionOf)).toBeNull()
  })
})

describe('checkVerdictThread', () => {
  const view = (key: string, over: { kind?: ThreadKind; resolved?: boolean; author?: 'bot' | 'user' } = {}) =>
    ({
      thread: { key, kind: over.kind ?? 'code', isResolved: over.resolved ?? false },
      messages: [{ actor: { login: 'x', kind: over.author ?? 'bot' } }],
    }) as unknown as ThreadView
  const refusal = (key: string) =>
    `${key} isn't an open bot thread on code in comments.json. Give verdicts only on those.`

  it('accepts only open bot threads on code', () => {
    const views = [
      view('t1'),
      view('t2', { author: 'user' }),
      view('t3', { resolved: true }),
      view('t4', { kind: 'main' }),
    ]

    expect(checkVerdictThread('t1', views)).toBeNull()
    expect(checkVerdictThread('t2', views)).toBe(refusal('t2'))
    expect(checkVerdictThread('t3', views)).toBe(refusal('t3'))
    expect(checkVerdictThread('t4', views)).toBe(refusal('t4'))
    expect(checkVerdictThread('t5', views)).toBe(refusal('t5'))
  })
})

describe('the tools schemas', () => {
  it('offers the review type kinds', () => {
    const tool = reportFindingTool(kinds)
    const properties = tool.inputSchema.properties as Record<string, { enum?: string[]; description?: string }>

    expect(properties.kind?.enum).toEqual(['Regression', 'Bug'])
    expect(properties.kind?.description).toContain('Regression: Worked before, breaks now')
    expect(tool.inputSchema.required).toEqual([
      'title',
      'kind',
      'severity',
      'before',
      'now',
      'regions',
      'howToCheck',
      'unconfirmed',
    ])
  })
})

const errorOf = (parsed: { ok: boolean; error?: string }) => (parsed.ok ? null : parsed.error)
const long = (length: number) => 'x'.repeat(length)

describe('length limits', () => {
  const tooLong = (field: string, max: number) => `${field} is ${max + 1} characters; keep it to ${max}.`

  it.each([
    ['before', 600],
    ['now', 600],
    ['howToCheck', 400],
    ['unconfirmed', 400],
  ])('report_finding refuses a long %s', (field, max) => {
    expect(errorOf(parseFinding({ ...valid, [field]: long(max + 1) }, kinds))).toBe(tooLong(field, max))
  })

  it('update_finding refuses a long or missing note', () => {
    const update = { key: 'f1', status: 'gone', regions: [] }

    expect(errorOf(parseUpdate({ ...update, note: long(401) }))).toBe(tooLong('note', 400))
    expect(errorOf(parseUpdate(update))).toBe('note is missing: say what you found.')
  })

  it('check_thread refuses a long reason', () => {
    const verdict = { thread: 't1', verdict: 'cant_tell', regions: [region] }

    expect(errorOf(parseVerdict({ ...verdict, reason: long(201) }))).toBe(tooLong('reason', 200))
  })

  it('finish_review refuses a long summary or notCovered', () => {
    expect(errorOf(parseFinish({ summary: long(601), notCovered: '' }))).toBe(tooLong('summary', 600))
    expect(errorOf(parseFinish({ summary: 's', notCovered: long(301) }))).toBe(tooLong('notCovered', 300))
  })

  it('puts the limits in the schemas', () => {
    const limits = (tool: { inputSchema: Record<string, unknown> }) =>
      Object.fromEntries(
        Object.entries(tool.inputSchema.properties as Record<string, { minLength?: number; maxLength?: number }>)
          .filter(([, property]) => property.maxLength !== undefined)
          .map(([name, property]) => [name, [property.minLength ?? 0, property.maxLength]]),
      )

    expect(limits(reportFindingTool(kinds))).toEqual({
      title: [1, 120],
      before: [1, 600],
      now: [1, 600],
      howToCheck: [1, 400],
      unconfirmed: [0, 400],
    })
    expect(limits(UPDATE_FINDING_TOOL)).toEqual({ note: [1, 400] })
    expect(limits(CHECK_THREAD_TOOL)).toEqual({ reason: [1, 200] })
    expect(limits(FINISH_REVIEW_TOOL)).toEqual({ summary: [1, 600], notCovered: [0, 300] })
  })
})

describe('parseUpdate', () => {
  it('keeps the fields', () => {
    const update = { key: 'f1', status: 'addressed', note: 'fixed', regions: [region] }

    expect(parseUpdate(update)).toEqual({ ok: true, value: update })
  })

  it('names each problem', () => {
    expect(errorOf(parseUpdate({ key: 'f1', status: 'fine', note: 'n', regions: [] }))).toBe(
      'status must be "addressed", "still_there", "gone" or "worse".',
    )
    expect(errorOf(parseUpdate({ status: 'gone', note: 'n', regions: [] }))).toBe(
      'key is missing: the key of the earlier finding.',
    )
  })
})

describe('parseVerdict', () => {
  it('turns the wire verdicts into kinds', () => {
    const verdict = (wire: string) => parseVerdict({ thread: 't1', verdict: wire, reason: 'r', regions: [region] })

    expect(verdict('doesnt_hold')).toEqual({
      ok: true,
      value: { thread: 't1', verdict: 'doesnt-hold', reason: 'r', regions: [region] },
    })
    expect(verdict('cant_tell')).toMatchObject({ ok: true, value: { verdict: 'cant-tell' } })
    expect(errorOf(verdict('maybe'))).toBe('verdict must be "doesnt_hold" or "cant_tell".')
  })

  it('needs a region', () => {
    expect(errorOf(parseVerdict({ thread: 't1', verdict: 'cant_tell', reason: 'r', regions: [] }))).toBe(
      'regions needs at least 1 entry: list the code it points at.',
    )
  })
})

describe('parseFinish', () => {
  it('keeps the fields, and notCovered may be empty', () => {
    expect(parseFinish({ summary: 'It does x.' })).toEqual({
      ok: true,
      value: { summary: 'It does x.', notCovered: '' },
    })
    expect(errorOf(parseFinish({}))).toBe('summary is missing: say what the PR does and what you found.')
  })

  it('asks for notCovered as a phrase that follows "Didn\'t cover"', () => {
    const properties = FINISH_REVIEW_TOOL.inputSchema.properties as Record<string, { description?: string }>

    expect(properties.notCovered!.description).toContain("as a phrase that follows 'Didn't cover'")
  })
})

describe('the other tools schemas', () => {
  const regionsOf = (tool: { inputSchema: Record<string, unknown> }) =>
    (tool.inputSchema.properties as Record<string, { minItems?: number; maxItems?: number }>).regions

  it('require their fields and bound regions', () => {
    expect(UPDATE_FINDING_TOOL.inputSchema.required).toEqual(['key', 'status', 'note', 'regions'])
    expect(CHECK_THREAD_TOOL.inputSchema.required).toEqual(['thread', 'verdict', 'reason', 'regions'])
    expect(FINISH_REVIEW_TOOL.inputSchema.required).toEqual(['summary', 'notCovered'])

    expect(regionsOf(UPDATE_FINDING_TOOL)).toMatchObject({ minItems: 0, maxItems: 8 })
    expect(regionsOf(CHECK_THREAD_TOOL)).toMatchObject({ minItems: 1, maxItems: 8 })
    expect(regionsOf(reportFindingTool(kinds))).toMatchObject({ minItems: 1, maxItems: 8 })
  })
})
