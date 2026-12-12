import { describe, expect, it } from 'vitest'
import type { Finding } from './findings'
import { commentPlace, commentText, findingForAgent, findingPlace, findingsForAgent } from './findingText'
import type { Region } from './regions'

const region = (over: Partial<Region>): Region => ({
  path: 'server/export.ts',
  at: 'head',
  start: 20,
  end: 21,
  firstLine: '',
  role: "the route's response",
  commit: 'h',
  changed: true,
  ...over,
})

const finding = (over: Partial<Finding> = {}): Finding =>
  ({
    prKey: 'o/r#214',
    key: 'f1',
    kind: 'Regression',
    title: 'A failure halfway saves a cut-off file',
    before: 'A failing query returned 500.',
    now: 'Rows go out with 200 before the query ends.',
    howToCheck: 'Make the query fail after the first page.',
    unconfirmed: 'whether anyone opens these in Excel.',
    regions: [
      region({}),
      region({ path: 'server/errors.ts', start: 9, end: 9, changed: false, role: "catches this route's errors" }),
    ],
    found: { reviewId: 'r1', typeName: 'Default', base: 'b', head: '4f2a1c9aaaa', own: false, at: 'T' },
    ...over,
  }) as Finding

const codeOf = (r: Region) =>
  r.changed
    ? { kind: 'diff' as const, text: "-  res.status(200).send(csv)\n+  res.status(200).type('text/csv')" }
    : { kind: 'code' as const, text: '  res.status(500).json({ error: err.message })' }

describe('findingForAgent', () => {
  it('is the claim, then its regions with their code', () => {
    expect(findingForAgent(finding(), { number: 214 }, codeOf))
      .toBe(`Regression: A failure halfway saves a cut-off file (PR #214, found at 4f2a1c9)

Before: A failing query returned 500.
Now: Rows go out with 200 before the query ends.
How to check: Make the query fail after the first page.
Couldn't confirm: whether anyone opens these in Excel.

server/export.ts:20-21 at head · changed in this PR · the route's response
\`\`\`diff
-  res.status(200).send(csv)
+  res.status(200).type('text/csv')
\`\`\`

server/errors.ts:9 at head · not changed · catches this route's errors
\`\`\`
  res.status(500).json({ error: err.message })
\`\`\``)
  })

  it("leaves out Couldn't confirm when everything was confirmed", () => {
    expect(findingForAgent(finding({ unconfirmed: '' }), { number: 214 }, codeOf)).not.toContain("Couldn't confirm")
  })

  it("says it was found in the developer's checkout", () => {
    const own = finding({ found: { ...finding().found, own: true } })

    expect(findingForAgent(own, { number: 214 }, codeOf).split('\n')[0]).toBe(
      'Regression: A failure halfway saves a cut-off file (PR #214, found in your checkout)',
    )
  })

  it('has only the header line for a region whose code is unknown', () => {
    const text = findingForAgent(finding(), { number: 214 }, () => null)

    expect(text).toContain(
      "server/export.ts:20-21 at head · changed in this PR · the route's response\n\nserver/errors.ts",
    )
    expect(text).not.toContain('```')
  })
})

describe('findingsForAgent', () => {
  it('separates several by a rule', () => {
    expect(findingsForAgent(['a', 'b'])).toBe('a\n\n---\n\nb')
  })
})

describe('commentText', () => {
  it('is the title as a sentence, then what happens now', () => {
    expect(commentText(finding())).toBe(
      'A failure halfway saves a cut-off file. Rows go out with 200 before the query ends.',
    )
  })

  it('keeps a title that ends in a question mark', () => {
    expect(commentText(finding({ title: 'Is the lock released?' }))).toBe(
      'Is the lock released? Rows go out with 200 before the query ends.',
    )
  })
})

describe('commentPlace', () => {
  const patch = '@@ -15,6 +15,8 @@\n a\n b\n c\n-d\n+e\n+f\n g\n h\n i'

  it('clips to the hunk the lines touch', () => {
    expect(commentPlace(region({ start: 18, end: 24 }), patch)).toEqual({
      subject: 'lines',
      side: 'new',
      startSide: 'new',
      start: 18,
      end: 22,
    })
  })

  it('reads a base region on the old side', () => {
    expect(commentPlace(region({ at: 'base', start: 16, end: 17 }), patch)).toMatchObject({
      side: 'old',
      start: 16,
      end: 17,
    })
  })

  it('is the whole file when no changed line is near', () => {
    expect(commentPlace(region({ start: 90, end: 95 }), patch)).toEqual({ subject: 'file' })
    expect(commentPlace(region({}), null)).toEqual({ subject: 'file' })
  })
})

describe('findingPlace', () => {
  it("is the first region's file name and first line", () => {
    expect(findingPlace(finding({ regions: [region({ path: 'server/export.ts', start: 20, end: 25 })] }))).toBe(
      'export.ts:20',
    )
  })
})
