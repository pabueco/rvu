// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { alignToSource } from '@core/documents/sourceText'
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
function shown(text: string, comments: MarkedComment[] = []): HTMLElement {
  const root = document.createElement('div')
  root.innerHTML = sanitizeHtml(renderDocument(text, '/docs/plan.md', comments).html)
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
    const { html, title } = renderDocument(text, '/docs/plan.md', [{ id: 'c1', places: [] }])

    expect(title).toBe('Plan')
    expect(html).toMatch(/^\s*<div class="doc-inline-comments" data-comments="c1"><\/div>/)
  })
})
