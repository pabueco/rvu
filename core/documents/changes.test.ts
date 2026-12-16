import { Text } from '@codemirror/state'
import { describe, expect, it } from 'vitest'
import { carryRange, changesToMark, sameWords, textChanges } from './changes'

const BEFORE =
  'Each **token** gets 10 exports a minute, counted in Redis with a sliding window.\n\nRequests over the limit get a `429` with a `Retry-After` header. The limit lives in `rateLimit.ts` next to the other middleware, so it’s easy to find.\n\n1. Return `429`.\n2. Test the limit and the header.\n\n- Should admins be exempt?\n- Do we need a per-account limit as well?\n'
const AFTER =
  'Each **token** gets `EXPORT_LIMIT` exports a minute (10 unless set), counted in the `rate_limits` table with a sliding window.\n\nThe limit lives in `rateLimit.ts`.\n\n1. Return `429`.\n2. Test the limit and the header.\n3. Document `EXPORT_LIMIT` in the ops runbook.\n\n- Admins and the export bot are exempt.\n- Do we need a per-account limit as well?\n'

/** Where the nth occurrence of some words is afterwards. */
function carriedRange(before: string, after: string, words: string, nth = 0) {
  let start = -1
  for (let i = 0; i <= nth; i++) start = before.indexOf(words, start + 1)
  return carryRange({ start, end: start + words.length }, textChanges(before, after))
}

/** What the nth occurrence of some words reads as afterwards. */
function carried(before: string, after: string, words: string, nth = 0) {
  const range = carriedRange(before, after, words, nth)
  return after.slice(range.start, range.end).trim()
}

describe('textChanges', () => {
  it.each([
    ['a revised plan', BEFORE, AFTER],
    ['the plan before it', AFTER, BEFORE],
    ['Windows line breaks', BEFORE, BEFORE.replaceAll('\n', '\r\n')],
    ['an emptied file', BEFORE, ''],
    ['characters of two units', 'Ship 🚀 it\n', 'Ship 🎉🚀 it now\n'],
  ])('leads to the new text: %s', (_name, before, after) => {
    const lines = (text: string) => Text.of(text.split('\n'))

    expect(textChanges(before, after).apply(lines(before)).toString()).toBe(after)
  })
})

describe('carryRange', () => {
  it.each([
    ['Redis', 0, 'the `rate_limits` table'],
    ['10 exports a minute', 0, '`EXPORT_LIMIT` exports a minute'],
    ['counted in', 0, 'counted in'],
    ['Should admins be exempt?', 0, 'Admins and the export bot are exempt.'],
    ['Requests over the limit', 0, ''],
    ['limit', 1, 'limit'],
    ['limit', 2, 'limit'],
  ])('takes “%s” (%i) along to what it reads as now', (words, nth, now) => {
    expect(carried(BEFORE, AFTER, words, nth)).toBe(now)
  })

  it('tells the same word in many places apart', () => {
    const before =
      'The API is here.\n\n| a | API |\n| - | - |\n| b | one API |\n| c | two API |\n\nThe API ends with API.\n'
    const after = `New intro.\n\n${before.replace('| b | one API |\n', '')}`

    expect(carried(before, after, 'API', 2)).toBe('')
    for (const nth of [0, 1, 3, 4, 5]) expect(carried(before, after, 'API', nth)).toBe('API')
    expect(carriedRange(before, after, 'API', 3).start).toBe(after.indexOf('two API') + 'two '.length)
  })

  it('leaves out text added right before or after the words', () => {
    expect(carried('say Redis now\n', 'say big Redis cluster now\n', 'Redis')).toBe('Redis')
  })

  it('keeps an empty range empty', () => {
    const range = carryRange({ start: 4, end: 4 }, textChanges('One Two', 'Zero One Two'))

    expect(range.start).toBe(range.end)
  })

  it('keeps deleted words gone when the text around them is replaced later', () => {
    const gone = carriedRange('Counted in Redis daily.', 'Counted daily.', 'in Redis')
    expect(gone.start).toBe(gone.end)

    const later = carryRange(gone, textChanges('Counted daily.', 'Measured hourly.'))
    expect(later.start).toBe(later.end)
  })

  it('tells the steps of a list apart when one of them is dropped', () => {
    const before = '1. Create the table\n2. Add the route\n3. Test the route\n4. Write the docs\n'
    const after = '1. Create the table\n2. Test the route\n3. Write the docs\n'

    expect(carried(before, after, 'Create the table')).toBe('Create the table')
    expect(carried(before, after, 'Add the route')).toBe('')
    expect(carried(before, after, '2. Add the route')).toBe('')
    expect(carried(before, after, 'Test the route')).toBe('Test the route')
    expect(carried(before, after, 'Write the docs')).toBe('Write the docs')
  })

  it('takes a place from beyond the text to its end', () => {
    expect(carryRange({ start: 4, end: 500 }, textChanges('One two', 'One two three'))).toEqual({ start: 4, end: 7 })
  })

  it('counts Windows line breaks as they are', () => {
    expect(carried('Redis.\r\n', 'New.\r\n\r\nRedis.\r\n', 'Redis')).toBe('Redis')
  })
})

describe('sameWords', () => {
  it('ignores how lines are wrapped', () => {
    expect(sameWords('is wrapped\nat thirty', 'is\nwrapped at  thirty')).toBe(true)
    expect(sameWords('Redis', 'redis')).toBe(false)
  })
})

describe('changesToMark', () => {
  it('finds new and replaced words, and where words were removed inside a line', () => {
    expect(changesToMark(BEFORE, AFTER).map(range => AFTER.slice(range.start, range.end))).toEqual([
      '`EXPORT_LIMIT`',
      '(10 unless set)',
      'the `rate_limits` table',
      '',
      '',
      '3. Document `EXPORT_LIMIT` in the ops runbook.',
      'Admins and the export bot are',
      '.',
    ])
  })

  it.each([
    ['a paragraph', 'It is in one file. It is easy to find.\n\nNext.\n', 'It is in one file.\n\nNext.\n', 18],
    ['a wrapped paragraph', 'It is in one file. It is\neasy to find.\n\nNext.\n', 'It is in one file.\n\nNext.\n', 18],
    ['a list item', '- Cache it, maybe in Redis\n- Test it\n', '- Cache it\n- Test it\n', 10],
  ])('finds where the end of %s was removed', (_block, before, after, end) => {
    expect(changesToMark(before, after)).toEqual([{ start: end, end }])
  })

  it.each([
    ['the first', 'One.\n2. Two.\n3. Three.\n', '1. Two.\n2. Three.\n'],
    ['a middle', 'One.\n2. Two.\n3. Three.\n', '1. One.\n2. Three.\n'],
    ['the last', 'One.\n2. Two.\n3. Three.\n', '1. One.\n2. Two.\n'],
  ])('finds nothing when %s step of a list is dropped', (_which, before, after) => {
    expect(changesToMark(`1. ${before}`, after)).toEqual([])
  })

  it('finds a number that isn’t a step’s', () => {
    const after = 'Wait 20 seconds.\n12 in a row.\n'

    expect(
      changesToMark('Wait 10 seconds.\n11 in a row.\n', after).map(range => after.slice(range.start, range.end)),
    ).toEqual(['20', '12'])
  })

  it.each([
    ['a paragraph is wrapped again', 'This one is wrapped\nat thirty.\n', 'This one is\nwrapped at thirty.\n'],
    ['a list item is wrapped again', '- One is wrapped\n  at thirty.\n', '- One is\n  wrapped at thirty.\n'],
    ['line breaks become Windows ones', 'One.\n\nTwo.\n', 'One.\r\n\r\nTwo.\r\n'],
    ['a whole paragraph is deleted', 'One.\n\nTwo.\n\nThree.\n', 'One.\n\nThree.\n'],
  ])('finds nothing when %s', (_change, before, after) => {
    expect(changesToMark(before, after)).toEqual([])
  })
})

it('compares two unrelated files without hanging', () => {
  const textOf = (words: string[]) =>
    Array.from({ length: 900 }, (_, line) =>
      line % 4 === 3 ? '' : Array.from({ length: 12 }, (_, i) => words[(line * 7 + i * i) % words.length]).join(' '),
    ).join('\n')
  const before = textOf(['limit', 'token', 'export', 'window', 'request', 'header', 'counted', 'the', 'a', 'minute'])
  const after = textOf([
    'sync',
    'fetch',
    'round',
    'store',
    'thread',
    'restart',
    'the',
    'column',
    'a',
    'schema',
    'empty',
  ])
  const startedAt = performance.now()

  textChanges(before, after)

  expect(before.length).toBeGreaterThan(45_000)
  expect(performance.now() - startedAt).toBeLessThan(2000)
})
