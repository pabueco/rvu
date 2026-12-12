import { describe, expect, it } from 'vitest'
import type { ThreadView } from '../domain/threadView'
import type { ThreadKind } from '../domain/types'
import type { Region, RegionInput, RegionSource } from './regions'
import {
  checkFindingRegions,
  checkUpdate,
  checkVerdictThread,
  parseFinding,
  reportFindingTool,
  toolReply,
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
    expect(error({ regions: [] })).toBe('regions needs at least 1 entry: the changed code first.')
    expect(error({ before: undefined })).toBe('before is missing: say what happened at BASE.')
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
    note: '',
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
  const refusal = (key: string) => `${key} isn't an open bot thread on code in comments.json. Give verdicts only on those.`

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

describe('toolReply', () => {
  it('puts the notes after the text', () => {
    expect(toolReply({ ok: true, notes: ['n'] }, 'Recorded as f1.')).toEqual({
      text: 'Recorded as f1.\nn',
      isError: false,
    })
  })

  it('joins the errors', () => {
    expect(toolReply({ ok: false, errors: ['a', 'b'] }, 'ok')).toEqual({ text: 'a\nb', isError: true })
  })
})
