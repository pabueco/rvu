import { describe, expect, it } from 'vitest'
import type { AgentResponse, Item } from '@core/agents/reports'
import { emptyLocalState, deriveThreadViews } from '@core/domain/threadView'
import type { ConvEvent, ThreadRecord } from '@core/domain/types'
import { anna, codeThread, comment, fileChange, item, pr, snapshot } from '@core/testing/builders'
import { searchPr, searchRows, type SearchInput } from './prSearch'
import { FIND_OPTIONS } from './textMatch'

const viewer = { login: 'me', teams: [] }
const PR = pr(1)

const input = (extra: Partial<SearchInput>): SearchInput => ({
  term: 'retry',
  options: FIND_OPTIONS,
  scope: 'whole',
  threads: [],
  items: [],
  files: [],
  ...extra,
})

const mainThread: ThreadRecord = { ...codeThread(PR, 'main'), key: `${PR.key}:main`, kind: 'main', path: null }

const description = (body: string): ConvEvent => ({
  id: 'description',
  kind: 'description',
  prKey: PR.key,
  threadKey: mainThread.key,
  at: '2025-12-30T00:00:00Z',
  actor: anna,
  body,
})

const views = (threads: ThreadRecord[], events: ConvEvent[]) =>
  deriveThreadViews({ snapshots: [snapshot(PR, { threads, events })], viewer, local: emptyLocalState() })

const agentItem = (extra: Partial<Item>) => ({ item: item(extra), reporter: 'Claude', prNumber: 1 })

describe('searchPr', () => {
  it('starts at two characters', () => {
    expect(searchPr(input({ term: 'r' }))).toBeNull()
    expect(searchPr(input({ term: ' re ' }))).not.toBeNull()
  })

  it('finds a call in unchanged code', () => {
    const file = fileChange('queue.ts', { patch: '@@ -0,0 +1 @@\n+a' })
    const results = searchPr(input({ files: [{ file, text: 'a\nqueue.scheduleRetry(job)\n' }] }))!

    expect(results.files[0]!.hits).toEqual([
      { side: 'new', line: 2, text: 'queue.scheduleRetry(job)', change: null, spans: [{ start: 14, end: 19 }] },
    ])
  })

  const changedFile = fileChange('retry.txt', { patch: '@@ -1,2 +1,2 @@\n-old retry\n+new retry\n keep retry' })

  it('marks added and removed lines', () => {
    const results = searchPr(input({ files: [{ file: changedFile, text: 'new retry\nkeep retry\n' }] }))!

    expect(results.files[0]!.hits.map(({ side, line, change }) => ({ side, line, change }))).toEqual([
      { side: 'old', line: 1, change: 'removed' },
      { side: 'new', line: 1, change: 'added' },
      { side: 'new', line: 2, change: null },
    ])
  })

  it('changed lines skip context', () => {
    const results = searchPr(
      input({ scope: 'changed', files: [{ file: changedFile, text: 'new retry\nkeep retry\n' }] }),
    )!

    expect(results.files[0]!.hits.map(hit => hit.text)).toEqual(['old retry', 'new retry'])
    expect(results.files[0]!.changedOnly).toBe(false)
  })

  it('falls back to changed lines without a text', () => {
    const results = searchPr(input({ files: [{ file: changedFile, text: null }] }))!

    expect(results.files[0]!.hits.map(hit => hit.text)).toEqual(['old retry', 'new retry'])
    expect(results.files[0]!.changedOnly).toBe(true)
  })

  it('matches file names', () => {
    const file = fileChange('src/retry.ts', { patch: '@@ -1 +1 @@\n-a\n+b' })
    const results = searchPr(input({ files: [{ file, text: 'b\n' }] }))!

    expect(results.files).toEqual([
      {
        path: 'src/retry.ts',
        status: 'modified',
        nameSpans: [{ start: 4, end: 9 }],
        hits: [],
        changedOnly: false,
        count: 1,
      },
    ])
  })

  it('skips binary files', () => {
    const file = fileChange('logo.png', { patch: null })

    expect(searchPr(input({ files: [{ file, text: null }] }))!.files).toEqual([])
  })

  it('counts the description once', () => {
    const threads = views([mainThread], [description('Adds retry with backoff, retry twice.')])
    const results = searchPr(input({ threads }))!

    expect(results.threads).toHaveLength(1)
    expect(results.threads[0]).toMatchObject({
      kind: 'description',
      place: 'Description',
      count: 2,
      messageId: 'description',
    })
    expect(results.threadMatches).toBe(2)
  })

  it('snippets start near the match', () => {
    const body = `${'x'.repeat(150)}retry${'y'.repeat(45)}`
    const thread = codeThread(PR, '1')
    const results = searchPr(input({ threads: views([thread], [comment(thread.key, PR.key, anna, '2026', body)]) }))!

    const { snippet, place, people } = results.threads[0]!
    expect(snippet.text.startsWith('…')).toBe(true)
    const [span] = snippet.spans
    expect(snippet.text.slice(span!.start, span!.end)).toBe('retry')
    expect(place).toBe('a.ts:1')
    expect(people).toEqual(['anna'])
  })

  it('follows whole word and case', () => {
    const file = fileChange('a.ts', { patch: null })
    const files = [{ file, text: 'retry retryCount\n' }]

    expect(searchPr(input({ term: 'Retry', options: { ...FIND_OPTIONS, matchCase: true }, files }))!.files).toEqual([])
    const whole = searchPr(input({ options: { ...FIND_OPTIONS, wholeWord: true }, files }))!
    expect(whole.files[0]!.hits[0]!.spans).toEqual([{ start: 0, end: 5 }])
  })

  it('finds agent items by title and text', () => {
    const results = searchPr(
      input({
        items: [
          agentItem({ key: 'i1', title: 'Add a retry', text: 'Nothing here.' }),
          agentItem({ key: 'i2', title: 'Backoff', text: 'First line.\nIt should retry later.' }),
        ],
      }),
    )!

    expect(results.items.map(({ key, snippet }) => ({ key, snippet: snippet?.text ?? null }))).toEqual([
      { key: 'i1', snippet: null },
      { key: 'i2', snippet: 'It should retry later.' },
    ])
    expect(results.items[0]!.title.spans).toEqual([{ start: 6, end: 11 }])
    expect(results.items[0]!.reporter).toBe('Claude')
  })

  it('marks answered items', () => {
    const answered = (kind: 'dismiss' | 'agree') =>
      searchPr(input({ items: [agentItem({ title: 'retry', answer: { kind, note: '', at: '2026' } })] }))!.items[0]!
        .answered

    expect(answered('dismiss')).toBe(true)
    expect(answered('agree')).toBe(false)
  })

  it('shows how an item ended, whoever ended it', () => {
    const outcome = (extra: Partial<Item>) =>
      searchPr(input({ items: [agentItem({ title: 'retry', ...extra })] }))!.items[0]!.outcome
    const doneByAgent: AgentResponse = {
      agent: { id: null, name: 'Codex' },
      kind: 'done',
      note: '',
      references: [],
      code: null,
      runId: 'run-2',
      at: '2026',
    }

    expect(outcome({ answer: { kind: 'dismiss', note: '', at: '2026' } })).toBe('dismiss')
    expect(outcome({ responses: [doneByAgent] })).toBe('done')
    expect(outcome({})).toBeNull()
  })

  it('counts every match', () => {
    const thread = codeThread(PR, '1')
    const results = searchPr(
      input({
        files: [{ file: fileChange('a.ts', { patch: null }), text: 'retry retry\nretry\n' }],
        threads: views([thread], [comment(thread.key, PR.key, anna, '2026', 'retry, retry')]),
        items: [agentItem({ title: 'retry', text: 'retry retry' })],
      }),
    )!

    expect([results.fileMatches, results.threadMatches, results.itemMatches]).toEqual([3, 2, 3])
  })
})

describe('searchRows', () => {
  it("rows leave out folded files' hits", () => {
    const results = searchPr(
      input({
        files: [
          { file: fileChange('a.ts', { patch: null }), text: 'retry\n' },
          { file: fileChange('b.ts', { patch: null }), text: 'retry\n' },
        ],
      }),
    )!

    const rows = searchRows(results, 'files', new Set(['a.ts'])).map(row =>
      row.kind === 'file'
        ? `${row.file.path}${row.folded ? ' folded' : ''}`
        : `${row.kind} ${'path' in row ? row.path : ''}`,
    )
    expect(rows).toEqual(['a.ts folded', 'b.ts', 'hit b.ts'])
  })
})
