// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { sanitizeHtml } from '~/platform/sanitize'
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
    expect(html).toContain('<h1 id="doc-later">Later</h1>')
  })

  it('is titled by the file name when the text starts with something else', () => {
    const { html, title } = render('Intro\n\n# Heading')

    expect(title).toBe('plan.md')
    expect(html).toContain('<h1 id="doc-heading">Heading</h1>')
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
