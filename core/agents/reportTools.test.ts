import { describe, expect, it } from 'vitest'
import { item, report } from '../testing/builders'
import { parseDone, parseItem, parseReport, REPORTING_TOOLS, reportsText } from './reportTools'

describe('parseReport', () => {
  const full = { title: 'Review', introduction: 'Exports stream now [1].', references: [{ path: 'a.ts' }] }

  it('starts a report', () => {
    expect(parseReport(full)).toEqual({
      ok: true,
      value: { kind: 'new', fields: { ...full, references: [{ kind: 'file', path: 'a.ts' }] } },
    })
  })

  it('names what a new report is missing, also when it’s empty', () => {
    expect(parseReport({ introduction: 'Exports stream now.' })).toEqual({ ok: false, errors: ['title is missing.'] })
    expect(parseReport({ title: '', introduction: null })).toEqual({
      ok: false,
      errors: ['title is missing.', 'introduction is missing.'],
    })
  })

  it('changes only what the call has', () => {
    const parsed = parseReport({ id: 'r1', title: 'Second look', introduction: null })

    expect(parsed).toStrictEqual({ ok: true, value: { kind: 'change', key: 'r1', fields: { title: 'Second look' } } })
  })

  it('turns away what isn’t text, or points at nothing', () => {
    expect(parseReport({ id: 'r1', title: 7, references: [{}] })).toEqual({
      ok: false,
      errors: ['title must be text.', 'references[0] needs a path, a comment or an item.'],
    })
  })
})

describe('parseItem', () => {
  const full = { report: 'r1', title: 'Drops rows', text: 'The last page is never sent.' }

  it('adds an item, which needs nobody unless it says so', () => {
    expect(parseItem(full)).toEqual({
      ok: true,
      value: {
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
      },
    })
  })

  it('names everything a new item is missing', () => {
    expect(parseItem({})).toEqual({
      ok: false,
      errors: ['report is missing.', 'title is missing.', 'text is missing.'],
    })
  })

  it('changes only what the call has', () => {
    const parsed = parseItem({ id: 'i1', needs_you: false })

    expect(parsed).toStrictEqual({ ok: true, value: { kind: 'change', key: 'i1', fields: { needsYou: false } } })
  })

  it('an empty list takes the labels and references away', () => {
    const parsed = parseItem({ id: 'i1', labels: [], references: [] })

    expect(parsed).toStrictEqual({
      ok: true,
      value: { kind: 'change', key: 'i1', fields: { labels: [], references: [] } },
    })
  })

  it('turns away labels that aren’t text, and answers that aren’t yes or no', () => {
    expect(parseItem({ ...full, labels: ['Bug', 7], needs_you: 'yes' })).toEqual({
      ok: false,
      errors: ['labels must be a list of text.', 'needs_you must be true or false.'],
    })
  })
})

describe('parseDone', () => {
  it('needs the item and a note', () => {
    expect(parseDone({ item: 'i1', note: 'Fixed in a1b2c3d' })).toEqual({
      ok: true,
      value: { key: 'i1', note: 'Fixed in a1b2c3d' },
    })
    expect(parseDone({})).toEqual({ ok: false, errors: ['item is missing.', 'note is missing.'] })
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
    const parsed = parseItem({ report: 'r1', title: 'Drops rows', text: 'Never sent.', references: asked })
    if (!parsed.ok || parsed.value.kind !== 'new') throw new Error('not taken')

    expect(parsed.value.fields.references).toStrictEqual([
      { kind: 'file', path: 'a.ts', showHere: true },
      { kind: 'file', path: 'b.ts' },
    ])
    const [{ items }] = read([report()], [item(parsed.value.fields)]) as [{ items: [{ references: unknown }] }]
    expect(items[0].references).toStrictEqual(asked)
  })

  it('a report’s own references have no show_here, in its schema or read from a call', () => {
    const schemaOf = (tool: string) =>
      JSON.stringify(REPORTING_TOOLS.find(({ name }) => name === tool)!.inputSchema.properties)
    const parsed = parseReport({
      title: 'Review',
      introduction: 'Fine.',
      references: [{ path: 'a.ts', show_here: true }],
    })

    expect(schemaOf('report_item')).toContain('show_here')
    expect(schemaOf('report')).not.toContain('show_here')
    expect(parsed).toStrictEqual({
      ok: true,
      value: {
        kind: 'new',
        fields: { title: 'Review', introduction: 'Fine.', references: [{ kind: 'file', path: 'a.ts' }] },
      },
    })
  })

  it('says who answered each item, and how', () => {
    const at = '2026-12-12T11:00:00Z'
    const items = [
      item({ key: 'i1', answer: { kind: 'dismiss', note: 'On purpose', at } }),
      item({ key: 'i2', answer: { kind: 'done', note: 'With a test', at, by: { name: 'Codex', note: 'Fixed' } } }),
      item({ key: 'i3', answer: { kind: 'done', note: '', at, by: null } }),
    ]

    expect(read([report()], items)).toMatchObject([
      {
        items: [
          { id: 'i1', answer: { kind: 'dismiss', note: 'On purpose', by: 'the developer' } },
          { id: 'i2', answer: { kind: 'done', note: 'Fixed', by: 'Codex', developer_note: 'With a test' } },
          { id: 'i3', answer: { kind: 'done', note: '', by: 'the developer' } },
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
