import { describe, expect, it } from 'vitest'
import { item, report } from '../testing/builders'
import type { AgentResponse } from './reports'
import { parseItem, parseReport, parseResponse, REPORTING_TOOLS, reportsText } from './reportTools'

describe('parseReport', () => {
  const full = { title: 'Review', introduction: 'Exports stream now [1].', references: [{ path: 'a.ts' }] }

  it('starts a report', () => {
    expect(parseReport(full)).toEqual({
      kind: 'new',
      fields: { ...full, references: [{ kind: 'file', path: 'a.ts' }] },
    })
  })

  it('names what a new report is missing, also when it’s empty', () => {
    expect(() => parseReport({ introduction: 'Exports stream now.' })).toThrow(/^title is missing\.$/)
    expect(() => parseReport({ title: '', introduction: null })).toThrow('title is missing.\nintroduction is missing.')
  })

  it('changes only what the call has', () => {
    const parsed = parseReport({ id: 'r1', title: 'Second look', introduction: null })

    expect(parsed).toStrictEqual({ kind: 'change', key: 'r1', fields: { title: 'Second look' } })
  })

  it('turns away what isn’t text, or points at nothing', () => {
    expect(() => parseReport({ id: 'r1', title: 7 })).toThrow('title must be text.')
    expect(() => parseReport({ id: 'r1', references: [{}] })).toThrow(
      'references[0] needs a path, a comment or an item.',
    )
  })
})

describe('parseItem', () => {
  const full = { report: 'r1', title: 'Drops rows', text: 'The last page is never sent.' }

  it('adds an item, which needs nobody unless it says so', () => {
    expect(parseItem(full)).toEqual({
      kind: 'new',
      reportKey: 'r1',
      fields: {
        title: full.title,
        text: full.text,
        references: [],
        labels: [],
        needsYou: false,
        important: false,
      },
    })
  })

  it('names everything a new item is missing', () => {
    expect(() => parseItem({})).toThrow('report is missing.\ntitle is missing.\ntext is missing.')
  })

  it('changes only what the call has', () => {
    const parsed = parseItem({ id: 'i1', needs_you: false })

    expect(parsed).toStrictEqual({ kind: 'change', key: 'i1', fields: { needsYou: false } })
  })

  it('an empty list takes the labels and references away', () => {
    const parsed = parseItem({ id: 'i1', labels: [], references: [] })

    expect(parsed).toStrictEqual({ kind: 'change', key: 'i1', fields: { labels: [], references: [] } })
  })

  it('turns away what has the wrong type, and names the first', () => {
    expect(() => parseItem({ report: 'r1', title: 3, text: 'x', labels: 'Bug' })).toThrow(/^title must be text\.$/)
    expect(() => parseItem({ ...full, labels: ['Bug', 7] })).toThrow('labels must be a list of text.')
    expect(() => parseItem({ ...full, needs_you: 'yes' })).toThrow('needs_you must be true or false.')
  })
})

describe('parseResponse', () => {
  it('reads a response', () => {
    const call = {
      item: 'i3',
      response: 'disagree',
      note: 'Still drops rows',
      references: [{ path: 'a.ts', start: 3 }],
    }

    expect(parseResponse(call)).toEqual({
      key: 'i3',
      kind: 'disagree',
      note: 'Still drops rows',
      references: [{ kind: 'lines', path: 'a.ts', at: 'head', start: 3, end: 3 }],
    })
  })

  it('says what’s missing or wrong', () => {
    expect(() => parseResponse({ item: 'i3' })).toThrow('response is missing.\nnote is missing.')
    expect(() => parseResponse({ item: 'i3', response: 'maybe', note: 'x' })).toThrow(
      'response must be agree, disagree or done.',
    )
  })
})

describe('reportsText', () => {
  const read = (...args: Parameters<typeof reportsText>) => JSON.parse(reportsText(...args)) as unknown

  it('has each report with its items, named as the calls name them', () => {
    const references = [
      { kind: 'lines', path: 'a.ts', at: 'base', start: 3, end: 4 },
      { kind: 'file', path: 'b.ts' },
      { kind: 'comment', threadKey: 'o/r#1:t:1' },
      { kind: 'item', itemKey: 'i1' },
    ] as const

    expect(read([report()], [item({ references: [...references], labels: ['Bug'] })])).toMatchObject([
      {
        id: 'r1',
        title: 'Review',
        by: 'Claude Code',
        items: [
          {
            id: 'i1',
            title: 'Drops rows',
            text: 'The last page is never sent [1].',
            references: [
              { path: 'a.ts', start: 3, end: 4, at: 'base' },
              { path: 'b.ts' },
              { comment: 'o/r#1:t:1' },
              { item: 'i1' },
            ],
            labels: ['Bug'],
            needs_you: true,
            important: false,
            code: { base: 'b1', head: 'h1' },
            answer: null,
          },
        ],
      },
    ])
  })

  it('an item keeps its marks, and list_reports gives them back as show_here: true', () => {
    const asked = [{ path: 'a.ts', show_here: true }, { path: 'b.ts' }]
    const { fields } = parseItem({ id: 'i1', references: asked })

    expect(fields.references).toStrictEqual([
      { kind: 'file', path: 'a.ts', showHere: true },
      { kind: 'file', path: 'b.ts' },
    ])
    const [{ items }] = read([report()], [item(fields)]) as [{ items: [{ references: unknown }] }]
    expect(items[0].references).toStrictEqual(asked)
  })

  it('only an item’s references have show_here in their schema', () => {
    const schemaOf = (tool: string) =>
      JSON.stringify(REPORTING_TOOLS.find(({ name }) => name === tool)!.inputSchema.properties)

    expect(schemaOf('report_item')).toContain('show_here')
    expect(schemaOf('report')).not.toContain('show_here')
  })

  it('lists each item’s answer as the developer’s, and its responses with who gave them', () => {
    const at = '2026-12-12T11:00:00Z'
    const response: AgentResponse = {
      agent: { id: 'codex', name: 'Codex' },
      kind: 'disagree',
      note: 'Still drops rows',
      references: [{ kind: 'lines', path: 'a.ts', at: 'head', start: 3, end: 3 }],
      code: null,
      runId: 'run-2',
      at,
    }
    const items = [
      item({ key: 'i1', answer: { kind: 'dismiss', note: 'On purpose', at } }),
      item({ key: 'i2', answer: { kind: 'agree', note: 'With a test', at }, responses: [response] }),
    ]

    expect(read([report()], items)).toMatchObject([
      {
        items: [
          { id: 'i1', answer: { kind: 'dismiss', note: 'On purpose' }, responses: [] },
          {
            id: 'i2',
            answer: { kind: 'agree', note: 'With a test' },
            responses: [
              {
                by: 'Codex',
                response: 'disagree',
                note: 'Still drops rows',
                references: [{ path: 'a.ts', start: 3, end: 3, at: 'head' }],
                code: null,
                at,
              },
            ],
          },
        ],
      },
    ])
  })

  it('keeps each item with its own report, and names the action of a command’s', () => {
    const reports = [report(), report({ key: 'r2', agent: null, actionName: 'Lint' })]
    const items = [item({ key: 'i1' }), item({ key: 'i2', reportKey: 'r2' })]

    expect(read(reports, items)).toMatchObject([
      { id: 'r1', items: [{ id: 'i1' }] },
      { id: 'r2', by: 'Lint', items: [{ id: 'i2' }] },
    ])
  })
})
