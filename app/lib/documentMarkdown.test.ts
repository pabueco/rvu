// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { changesToMark } from '@core/documents/changes'
import { alignToSource, type SourceRange } from '@core/documents/sourceText'
import { sanitizeHtml } from '~/platform/sanitize'
import type { MarkedComment } from './documentAnnotations'
import { renderDocument } from './documentMarkdown'

const render = (text: string, path = '/docs/plan.md') => renderDocument(text, path)

describe('renderDocument', () => {
  it('renders GFM tables, task lists and strikethrough', () => {
    const { html } = render('| a | b |\n|---|---|\n| 1 | 2 |\n\n- [x] done\n\n~~gone~~')

    expect(html).toContain('<table')
    expect(html).toContain('type="checkbox"')
    expect(html).toContain('<del>')
  })

  it('gives headings prefixed ids and lists the h2 and h3 ones', () => {
    const { html, headings } = render('# Title\n\n## Open questions\n\n### `Code` bit\n\n#### Deep')

    expect(html).toContain('<h2 id="doc-open-questions">')
    expect(headings).toEqual([
      { depth: 2, text: 'Open questions', id: 'doc-open-questions' },
      { depth: 3, text: 'Code bit', id: 'doc-code-bit' },
    ])
  })

  it('takes a leading h1 out of the text as the title', () => {
    const { html, title } = render('# Rate *limit*\n\nBody\n\n# Later')

    expect(title).toBe('Rate limit')
    expect(html).not.toContain('Rate')
    expect(html).toMatch(/<h1 id="doc-later">.*Later.*<\/h1>/)
  })

  it('is titled by the file name when the text starts with something else', () => {
    const { html, title } = render('Intro\n\n# Heading')

    expect(title).toBe('plan.md')
    expect(html).toMatch(/<h1 id="doc-heading">.*Heading.*<\/h1>/)
  })

  it('is titled by the file name when the leading heading is empty', () => {
    expect(render('# \n\nBody').title).toBe('plan.md')
  })

  it('leaves YAML front matter out, so the leading heading after it is still the title', () => {
    const { html, title, headings } = render('---\ntitle: x\ntags: [a]\n---\n\n# Plan\n\n## Steps')

    expect(title).toBe('Plan')
    expect(html).not.toContain('title: x')
    expect(html).not.toContain('<hr>')
    expect(headings.map(heading => heading.text)).toEqual(['Steps'])
  })

  it('keeps heading ids that clash with DOM properties through sanitizing', () => {
    const { html } = render('## Images')

    expect(sanitizeHtml(html)).toContain('id="doc-images"')
  })

  it('marks the language of code fences', () => {
    expect(render('```ts\nconst a = 1\n```').html).toContain('<code class="language-ts">')
  })

  it('drops raw HTML', () => {
    const { html } = render('<script>alert(1)</script>\n\n<div onclick="x()">hi</div>')

    expect(html).not.toContain('script')
    expect(html).not.toContain('onclick')
  })

  it('resolves relative images against the document folder', () => {
    const { html } = render('![d](./img/a.png) ![e](../up.png) ![f](/abs/b.png)')

    expect(html).toContain('<img alt="d" data-local-src="/docs/img/a.png">')
    expect(html).toContain('data-local-src="/up.png"')
    expect(html).toContain('data-local-src="/abs/b.png"')
    expect(html).not.toContain(' src=')
  })

  it('keeps the local image source through sanitizing', () => {
    const { html } = render('![d](./img/a.png)')

    expect(sanitizeHtml(html)).toContain('data-local-src="/docs/img/a.png"')
  })

  it('keeps web images as they are', () => {
    expect(render('![w](https://example.com/a.png)').html).toContain('src="https://example.com/a.png"')
  })

  it('keeps data images as they are', () => {
    expect(render('![d](data:image/png;base64,AAAA)').html).toContain('src="data:image/png;base64,AAAA"')
  })

  it('decodes the file name of a local image', () => {
    expect(render('![d](<my img.png>)').html).toContain('data-local-src="/docs/my img.png"')
  })

  it('drops the query and hash of a local image', () => {
    const { html } = render('![d](a.png?x=1#top)')

    expect(html).toContain('data-local-src="/docs/a.png"')
  })

  it('keeps a malformed escape in a local image path', () => {
    expect(render('![d](a%zz.png)').html).toContain('data-local-src="/docs/a%zz.png"')
  })
})

/** As the reader shows it, so these also prove that sanitizing keeps the annotations. */
function shown(text: string, comments: MarkedComment[] = [], changes: SourceRange[] = []): HTMLElement {
  const root = document.createElement('div')
  root.innerHTML = sanitizeHtml(renderDocument(text, '/docs/plan.md', { comments, changes }).html)
  return root
}

/** The place from the start of `first` to the end of `last`. */
function placeOf(text: string, first: string, last = first) {
  const start = text.indexOf(first)
  return { start, end: text.indexOf(last, start) + last.length }
}

const runsIn = (root: Element) =>
  [...root.querySelectorAll<HTMLElement>('[data-s]')].map(run => ({
    tag: run.tagName.toLowerCase(),
    text: run.textContent,
    start: Number(run.dataset.s),
    end: Number(run.dataset.e),
  }))

const marksIn = (root: Element) =>
  [...root.querySelectorAll<HTMLElement>('mark')].map(mark => [mark.textContent, mark.dataset.comments])

const tagsOf = (elements: Iterable<Element>) => [...elements].map(element => element.tagName.toLowerCase())

describe('source runs', () => {
  it('say which source each piece of text came from', () => {
    const text = 'Each **token** gets\n  10 \\*exports\\*, see `429`.\n\n- one\n- [two](https://x.y)'
    const runs = runsIn(shown(text))

    for (const run of runs) {
      const source = text.slice(run.start, run.end)
      const aligned = alignToSource(run.text, source)
      expect(aligned.map(({ start, end }) => source.slice(start, end)).join('')).toBe(run.text)
    }
    expect(runs.map(run => text.slice(run.start, run.end))).toEqual([
      'Each ',
      'token',
      ' gets\n  10 \\*exports\\*, see ',
      '`429`',
      '.',
      'one',
      'two',
    ])
  })

  it('of a code block start after the opening fence and end before the closing one', () => {
    const text = 'Look:\n\n```ts\ntype A = 1\n```\n\nEnd.'
    const pre = runsIn(shown(text)).find(run => run.tag === 'pre')!

    expect(pre.start).toBe(text.indexOf('type'))
    expect(text.slice(pre.start, pre.end)).toBe('type A = 1\n')
  })

  it('of an indented or unclosed code block hold all its code', () => {
    const indented = 'Look:\n\n    a = 1\n    b = 2\n\nEnd.'
    const unclosed = '```\na = 1'
    const codeOf = (text: string) => {
      const { start, end } = runsIn(shown(text)).find(run => run.tag === 'pre')!
      return text.slice(start, end)
    }

    expect(codeOf(indented)).toContain('a = 1\n    b = 2')
    expect(codeOf(unclosed)).toBe('a = 1')
  })
})

describe('comment marks', () => {
  const on = (id: string, ...places: MarkedComment['places']): MarkedComment => ({ id, places })

  it('cover the words of a comment inside a paragraph', () => {
    const text = 'Each token gets 10 exports a minute.'
    const root = shown(text, [on('c1', placeOf(text, '10 exports'))])

    expect(marksIn(root)).toEqual([['10 exports', 'c1']])
    expect(root.querySelector('[data-band]')).toBeNull()
    expect(root.textContent.trim()).toBe(text)
  })

  it('say which place of the comment they are', () => {
    const text = 'Each token gets 10 exports a minute.'
    const root = shown(text, [on('c1', placeOf(text, 'token'), placeOf(text, 'exports'))])

    expect([...root.querySelectorAll<HTMLElement>('mark')].map(mark => mark.dataset.places)).toEqual(['c1/0', 'c1/1'])
  })

  it('keep the source of an escaped character whole when they split a run at it', () => {
    const text = 'say \\*it'
    const runs = runsIn(shown(text, [on('c1', placeOf(text, '\\*it'))]))

    expect(runs.map(run => text.slice(run.start, run.end))).toEqual(['say ', '\\*it'])
  })

  it('carry both comments where two overlap', () => {
    const text = 'Each token gets 10 exports a minute.'
    const root = shown(text, [on('c1', placeOf(text, 'token gets')), on('c2', placeOf(text, 'gets 10'))])

    expect(marksIn(root)).toEqual([
      ['token ', 'c1'],
      ['gets', 'c1 c2'],
      [' 10', 'c2'],
    ])
  })

  it('cover exactly their characters in a code block', () => {
    const text = '```ts\nconst a = 1\nconst b = 2\n```'
    const root = shown(text, [on('c1', placeOf(text, 'a = 1', 'const b'))])

    expect(marksIn(root)).toEqual([['a = 1\nconst b', 'c1']])
    expect(root.querySelector('mark')!.hasAttribute('data-s')).toBe(false)
    expect(root.querySelector('pre')!.textContent).toBe('const a = 1\nconst b = 2\n')
  })

  it('run on through every block when a comment starts inside one', () => {
    const text = 'First one.\n\nSecond one.'
    const root = shown(text, [on('c1', placeOf(text, 'one.', 'Second one.'))])

    expect(marksIn(root)).toEqual([
      ['one.', 'c1'],
      ['Second one.', 'c1'],
    ])
    expect(root.querySelector('[data-band]')).toBeNull()
  })
})

describe('comment bands', () => {
  it('lie behind a paragraph a comment covers whole, with no marks in it', () => {
    const text = 'Each **token** gets\n`10` exports.\n\nMore.'
    const root = shown(text, [{ id: 'c1', places: [placeOf(text, 'Each', 'exports.')] }])
    const bands = root.querySelectorAll<HTMLElement>('[data-band]')

    expect(tagsOf(bands)).toEqual(['p'])
    expect(bands[0]!.dataset).toMatchObject({ band: 'c1', places: 'c1/0' })
    expect(marksIn(root)).toEqual([])
  })

  it('lie behind each list item a comment covers whole', () => {
    const text = '1. One.\n2. Two.\n3. Three.'
    const root = shown(text, [{ id: 'c1', places: [placeOf(text, 'One.', 'Two.')] }])

    expect(tagsOf(root.querySelectorAll('[data-band="c1"]'))).toEqual(['li', 'li'])
  })

  it('lie behind a code block picked without the line break that ends it', () => {
    const text = '```ts\n  a = 1\n```'
    const root = shown(text, [{ id: 'c1', places: [placeOf(text, 'a = 1')] }])

    expect(tagsOf(root.querySelectorAll('[data-band]'))).toEqual(['pre'])
  })
})

describe('room for inline comments', () => {
  it('follows the block a comment ends in', () => {
    const text = 'Intro.\n\nMore.\n\nOutro.'
    const slot = shown(text, [{ id: 'c1', places: [placeOf(text, 'More')] }]).querySelector('.doc-inline-comments')!

    expect(slot.getAttribute('data-comments')).toBe('c1')
    expect(slot.previousElementSibling?.textContent).toBe('More.')
  })

  it('follows the list item a comment ends in, as an item itself', () => {
    const text = '1. One here.\n   - Inner one.\n   - Inner two.\n2. Two.'
    const root = shown(text, [
      { id: 'c1', places: [placeOf(text, 'One')] },
      { id: 'c2', places: [placeOf(text, 'Inner one.')] },
    ])
    const [inner, outer] = root.querySelectorAll('.doc-inline-comments')

    expect(inner?.matches('ul > li[data-comments="c2"]')).toBe(true)
    expect(inner?.previousElementSibling?.textContent).toBe('Inner one.')
    expect(outer?.matches('ol > li[data-comments="c1"]')).toBe(true)
    expect(outer?.nextElementSibling?.textContent).toBe('Two.')
  })

  it('comes first for a comment with no place left, below the title', () => {
    const text = '# Plan\n\nIntro.'
    const { html, title } = renderDocument(text, '/docs/plan.md', { comments: [{ id: 'c1', places: [] }] })

    expect(title).toBe('Plan')
    expect(html).toMatch(/^\s*<div class="doc-inline-comments" data-comments="c1"><\/div>/)
  })
})

describe('changes', () => {
  const BEFORE =
    '## Approach\n\nEach **token** gets 10 exports a minute, counted in Redis with a sliding window.\n\nRequests over the limit get a `429` with a `Retry-After` header. The limit lives in `rateLimit.ts` next to the other middleware, so it’s easy to find.\n\n## Steps\n\n1. Return `429`.\n2. Test the limit and the header.\n\n## Open questions\n\n- Should admins be exempt?\n- Do we need a per-account limit as well?\n'
  const AFTER =
    '## Approach\n\nEach **token** gets `EXPORT_LIMIT` exports a minute (10 unless set), counted in the `rate_limits` table with a sliding window.\n\nThe limit lives in `rateLimit.ts`.\n\n## Steps\n\n1. Return `429`.\n2. Test the limit and the header.\n3. Document `EXPORT_LIMIT` in the ops runbook.\n\n## Open questions\n\n- Admins and the export bot are exempt.\n- Do we need a per-account limit as well?\n'

  const changesIn = (before: string, after: string) =>
    renderDocument(after, '/docs/plan.md', { changes: changesToMark(before, after) }).changes

  const after = (before: string, text: string, comments: MarkedComment[] = []) =>
    shown(text, comments, changesToMark(before, text))

  const changedWords = (root: Element) => [...root.querySelectorAll('mark[data-changed]')].map(mark => mark.textContent)

  /** The blocks in a band of changes, with their keys. */
  const bandsIn = (root: Element) =>
    [...root.querySelectorAll<HTMLElement>('[data-places*="change/"]')].map(block => [
      block.textContent.trim().split('\n')[0],
      block.dataset.places,
    ])

  it('mark the new words of a block that changed in part', () => {
    const root = after(BEFORE, AFTER)

    expect(changedWords(root).join('|')).toBe('EXPORT_LIMIT|(10 unless set)|the |rate_limits| table')
    expect(new Set([...root.querySelectorAll('mark[data-changed]')].map(mark => mark.closest('p')))).toHaveLength(1)
  })

  it('put the blocks that mostly changed, or only lost words, in a band', () => {
    expect(bandsIn(after(BEFORE, AFTER))).toEqual([
      ['The limit lives in rateLimit.ts.', 'change/0'],
      ['Document EXPORT_LIMIT in the ops runbook.', 'change/1'],
      ['Admins and the export bot are exempt.', 'change/2'],
    ])
  })

  it('count as one passage when their blocks are next to each other, and know their sections', () => {
    expect(changesIn(BEFORE, AFTER)).toEqual({
      passages: 3,
      bands: ['change/0', 'change/1', 'change/2'],
      sections: ['doc-approach', 'doc-steps', 'doc-open-questions'],
    })
  })

  it('share a band between new blocks in a row', () => {
    const before = 'One.\n\nFour.\n'
    const text = 'One.\n\nTwo is new.\n\nThree is too.\n\nFour.\n'

    expect(bandsIn(after(before, text))).toEqual([
      ['Two is new.', 'change/0'],
      ['Three is too.', 'change/0'],
    ])
    expect(changesIn(before, text)).toEqual({ passages: 1, bands: ['change/0'], sections: [null] })
  })

  it('put a paragraph in a band when words were only removed from it', () => {
    const root = after('Steps run daily at noon for all.', 'Steps run for all.')

    expect(bandsIn(root)).toEqual([['Steps run for all.', 'change/0']])
    expect(changedWords(root)).toEqual([])
  })

  it('leave the steps after a new one alone, though their numbers changed', () => {
    const before = '1. Count requests.\n2. Return an error.\n3. Add the header.\n4. Test it all.\n'
    const text = '1. Count requests.\n2. Log the client.\n3. Return an error.\n4. Add the header.\n5. Test it all.\n'

    expect(bandsIn(after(before, text))).toEqual([['Log the client.', 'change/0']])
    expect(changesIn(before, text).passages).toBe(1)
  })

  it('put a paragraph in a band when only a link’s target changed', () => {
    const root = after('See [the plan](a.md) first.', 'See [the plan](b.md) first.')

    expect(bandsIn(root)).toEqual([['See the plan first.', 'change/0']])
  })

  it('put a paragraph in a band when only a number in a link’s target changed', () => {
    const root = after('See [the PR](https://x.y/pull/12).', 'See [the PR](https://x.y/pull/13).')

    expect(bandsIn(root)).toEqual([['See the PR.', 'change/0']])
  })

  it('leave the steps after a dropped one alone', () => {
    const before = '1. Count requests.\n2. Log the client.\n3. Return an error.\n4. Test it all.\n'
    const text = '1. Count requests.\n2. Return an error.\n3. Test it all.\n'

    expect(changesIn(before, text)).toEqual({ passages: 0, bands: [], sections: [] })
  })

  it('put a paragraph in a band when its last sentence was removed', () => {
    const root = after('It is in one file. It is easy to find.\n\nNext.\n', 'It is in one file.\n\nNext.\n')

    expect(bandsIn(root)).toEqual([['It is in one file.', 'change/0']])
  })

  it('in the title count for the part before the first heading', () => {
    const text = '# Our plan\n\nIntro.\n\n## Goal\n\nOne login.\n'

    expect(changesIn(text.replace('Our plan', 'Plan'), text)).toEqual({ passages: 0, bands: [], sections: [null] })
    expect(changesIn(text.replace('Intro.', 'Hello.'), text).sections).toEqual([null])
  })

  it('leave the item around a changed one out', () => {
    const before = '- Outer item.\n  - Inner one.\n- Last item.\n'
    const root = after(before, before.replace('Inner one.', 'Something else entirely.'))

    expect(bandsIn(root)).toEqual([['Something else entirely.', 'change/0']])
  })

  it('mark the words of a changed item when the items in it stayed', () => {
    const before = '- Outer item.\n  - Inner one.\n- Last item.\n'
    const root = after(before, before.replace('Outer item', 'Wholly different words'))

    expect(bandsIn(root)).toEqual([])
    expect(changedWords(root)).toEqual(['Wholly different words'])
  })

  it('share one mark with a comment on the same words', () => {
    const text = 'Each token is counted in a table with a sliding window.'
    const root = after('Each token is counted in Redis with a sliding window.', text, [
      { id: 'c1', places: [placeOf(text, 'a table')] },
    ])
    const marks = root.querySelectorAll<HTMLElement>('mark')

    expect(marks).toHaveLength(1)
    expect(marks[0]!.dataset).toMatchObject({ comments: 'c1', places: 'c1/0', changed: '' })
  })

  it('share a block with a comment on all of it', () => {
    const root = after('One.\n', 'One.\n\nTwo is new.\n', [
      { id: 'c1', places: [placeOf('One.\n\nTwo is new.\n', 'Two is new.')] },
    ])

    expect(root.querySelector<HTMLElement>('[data-band]')!.dataset).toMatchObject({
      band: 'c1',
      places: 'c1/0 change/0',
    })
  })

  it('mark the lines that changed in a code block', () => {
    const code = (limit: string) => `\`\`\`ts\nconst perMinute = ${limit}\nconst header = 'Retry-After'\n\`\`\`\n`
    const root = after(code('10'), code('limitOf(token)'))

    expect(changedWords(root).join('')).toBe('limitOf(token)')
    expect(root.querySelector('pre')!.contains(root.querySelector('mark'))).toBe(true)
  })

  it('leave the text as it was without any', () => {
    expect(shown(AFTER).innerHTML).not.toContain('chang')
    expect(renderDocument(AFTER, '/docs/plan.md').changes).toEqual({ passages: 0, bands: [], sections: [] })
  })
})
