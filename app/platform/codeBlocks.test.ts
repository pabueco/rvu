// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import {
  addCodeBlockButtons,
  codeBlockLanguage,
  codeBlockToToggle,
  codeToCopy,
  highlightCodeBlocks,
  inlineCodeToCopy,
  toggleCodeBlock,
} from './codeBlocks'

function render(html: string, opened = new Set<string>()) {
  const root = document.createElement('div')
  root.innerHTML = html
  addCodeBlockButtons(root, opened)
  return root
}

const buttons = (root: Element) => [...root.querySelectorAll('button.code-copy')]

/** Code of the given number of lines, ending in a newline as GitHub's does. */
const lines = (count: number) => Array.from({ length: count }, (_, i) => `line ${i + 1}`).join('\n') + '\n'

describe('addCodeBlockButtons', () => {
  it.each([
    ['a plain block, as previews have', '<pre class="notranslate"><code class="notranslate">a\n</code></pre>', 'a'],
    [
      "GitHub's snippet wrapper",
      '<div class="snippet-clipboard-content overflow-auto" data-snippet-clipboard-copy-content="a"><pre><code>a</code></pre></div>',
      'a',
    ],
    [
      'a highlighted block',
      '<div class="highlight highlight-source-json"><pre>{<span class="pl-ent">"a"</span>: <span class="pl-c1">1</span>}</pre></div>',
      '{"a": 1}',
    ],
  ])('copies the code of %s', (_name, html, code) => {
    const [button] = buttons(render(html))
    expect(codeToCopy(button!)).toBe(code)
  })

  it('gives each block its own button', () => {
    const root = render('<pre>one</pre><p>between</p><pre>two</pre>')
    expect(buttons(root).map(codeToCopy)).toEqual(['one', 'two'])
  })

  it("keeps the buttons out of the block, so they don't scroll with the code", () => {
    const root = render(`<pre>${lines(21)}</pre>`)
    expect(root.querySelectorAll('button')).toHaveLength(2)
    expect(root.querySelector('pre')!.querySelector('button')).toBeNull()
    expect(root.querySelector('pre')!.textContent).toBe(lines(21))
  })

  it("keeps the inside of a block's lines, only trimming the newline at its end", () => {
    const [button] = buttons(render('<pre>  one\n\n  two\n</pre>'))
    expect(codeToCopy(button!)).toBe('  one\n\n  two')
  })

  it('names what the button does', () => {
    expect(buttons(render('<pre>one</pre>'))[0]!.getAttribute('aria-label')).toBe('Copy code')
  })

  it.each([
    ['inline code', '<p><code>a</code></p>'],
    [
      'a suggested change',
      '<div class="blob-wrapper"><table><tr><td class="blob-code-inner">a</td></tr></table></div>',
    ],
    ['no code', '<p>a</p>'],
  ])('adds nothing to %s', (_name, html) => {
    expect(buttons(render(html))).toEqual([])
  })
})

describe('folding', () => {
  const foldOf = (root: Element) => root.querySelector('button.code-fold')
  const isFolded = (root: Element) => root.querySelector('.code-block')!.hasAttribute('data-folded')

  it('starts a block of more than 20 lines folded', () => {
    const root = render(`<pre>${lines(21)}</pre>`)
    expect(isFolded(root)).toBe(true)
    expect(foldOf(root)!.getAttribute('aria-label')).toBe('Expand code')
    expect(foldOf(root)!.getAttribute('aria-expanded')).toBe('false')
  })

  it('leaves a block of 20 lines open, with no fold button', () => {
    const root = render(`<pre>${lines(20)}</pre>`)
    expect(isFolded(root)).toBe(false)
    expect(foldOf(root)).toBeNull()
  })

  it('opens the block and folds it again', () => {
    const root = render(`<pre>${lines(21)}</pre>`)
    const fold = foldOf(root)!
    const block = root.querySelector('.code-block')!

    toggleCodeBlock(block, new Set())
    expect(isFolded(root)).toBe(false)
    expect(fold.getAttribute('aria-label')).toBe('Collapse code')
    expect(fold.getAttribute('title')).toBe('Collapse code')
    expect(fold.getAttribute('aria-expanded')).toBe('true')

    toggleCodeBlock(block, new Set())
    expect(isFolded(root)).toBe(true)
    expect(fold.getAttribute('aria-label')).toBe('Expand code')
  })

  it('keeps a block opened by hand open when its text renders again', () => {
    const opened = new Set<string>()
    const html = `<pre>${lines(21)}</pre>`
    const block = render(html, opened).querySelector('.code-block')!

    toggleCodeBlock(block, opened)
    expect(isFolded(render(html, opened))).toBe(false)

    toggleCodeBlock(block, opened)
    expect(isFolded(render(html, opened))).toBe(true)
  })

  it('toggles from the fold button, and opens a folded block clicked anywhere', () => {
    const root = render(`<pre><code>${lines(21)}</code></pre>`)
    const block = root.querySelector('.code-block')
    expect(codeBlockToToggle(foldOf(root)!)).toBe(block)
    expect(codeBlockToToggle(root.querySelector('code')!)).toBe(block)
  })

  it("leaves a click on an open block's code, and on the copy button, alone", () => {
    const root = render(`<pre><code>${lines(21)}</code></pre>`)
    expect(codeBlockToToggle(buttons(root)[0]!)).toBeNull()

    toggleCodeBlock(root.querySelector('.code-block')!, new Set())
    expect(codeBlockToToggle(root.querySelector('code')!)).toBeNull()
    expect(codeBlockToToggle(foldOf(root)!)).toBe(root.querySelector('.code-block'))
  })

  it('copies all of a folded block', () => {
    const [button] = buttons(render(`<pre>${lines(21)}</pre>`))
    expect(codeToCopy(button!)).toBe(lines(21).replace(/\n$/, ''))
  })
})

describe('codeToCopy', () => {
  it("finds nothing for a button that isn't next to a block", () => {
    const root = document.createElement('div')
    root.innerHTML = '<button class="code-copy">x</button>'
    expect(codeToCopy(root.querySelector('button')!)).toBeNull()
  })
})

describe('inlineCodeToCopy', () => {
  function clickTarget(html: string) {
    const root = document.createElement('div')
    root.innerHTML = html
    return root.querySelector('[data-target]')!
  }

  it.each([
    ['inline code', '<p><code data-target>a</code></p>'],
    ['an element inside inline code', '<p><code><span data-target>a</span></code></p>'],
  ])('copies the text of %s', (_name, html) => {
    expect(inlineCodeToCopy(clickTarget(html))).toBe('a')
  })

  it.each([
    ['code in a block', '<pre><code data-target>a</code></pre>'],
    ['code in a link', '<a href="#"><code data-target>a</code></a>'],
    ['code in a summary', '<details><summary><code data-target>a</code></summary></details>'],
    ['text outside code', '<p data-target>a <code>b</code></p>'],
  ])('finds nothing for %s', (_name, html) => {
    expect(inlineCodeToCopy(clickTarget(html))).toBeNull()
  })
})

describe('codeBlockLanguage', () => {
  function preOf(html: string) {
    const root = document.createElement('div')
    root.innerHTML = html
    return root.querySelector('pre')!
  }

  it.each([
    ['a fence', '<pre><code class="language-ts">a</code></pre>', 'ts'],
    ["GitHub's highlighted block", '<div class="highlight highlight-source-python"><pre>a</pre></div>', 'python'],
    [
      "GitHub's block for a markup language",
      '<div class="highlight highlight-text-html-basic"><pre>a</pre></div>',
      'html',
    ],
    ["a preview's block", '<pre lang="rust"><code>a</code></pre>', 'rust'],
    ['a block without one', '<pre>a</pre>', 'text'],
  ])('reads the language of %s', (_name, html, language) => {
    expect(codeBlockLanguage(preOf(html))).toBe(language)
  })
})

describe('highlightCodeBlocks', () => {
  const THEME = 'pierre-dark-soft'

  function root(html: string) {
    const element = document.createElement('div')
    element.innerHTML = html
    return element
  }

  const colored = (element: Element) => element.querySelectorAll('pre span[style*="color"]')

  it('colors the code, keeping its text', async () => {
    const element = root('<pre><code class="language-ts">const a = 1</code></pre>')
    await highlightCodeBlocks(element, THEME)
    expect(element.querySelector('pre')!.textContent).toBe('const a = 1')
    expect(colored(element).length).toBeGreaterThan(1)
  })

  it('keeps the text of a language it doesn’t know', async () => {
    const element = root('<pre><code class="language-not-a-language">graph TD\n  A --> B</code></pre>')
    await highlightCodeBlocks(element, THEME)
    expect(element.querySelector('pre')!.textContent).toBe('graph TD\n  A --> B')
  })

  it('keeps the links and markup of a block without a language, in the theme’s colors', async () => {
    const html = '<pre>See <a href="https://example.com">the run</a> and <b>this</b></pre>'
    const element = root(html)
    await highlightCodeBlocks(element, THEME)

    const pre = element.querySelector('pre')!
    expect(pre.innerHTML).toBe(root(html).querySelector('pre')!.innerHTML)
    expect(pre.style.getPropertyValue('--code-theme-bg')).not.toBe('')
  })

  it('leaves the code to copy as it was, before or after the buttons', async () => {
    const before = root('<pre><code class="language-ts">const a = 1\n</code></pre>')
    await highlightCodeBlocks(before, THEME)
    addCodeBlockButtons(before, new Set())

    const after = root('<pre><code class="language-ts">const a = 1\n</code></pre>')
    addCodeBlockButtons(after, new Set())
    await highlightCodeBlocks(after, THEME)

    expect(codeToCopy(buttons(before)[0]!)).toBe('const a = 1')
    expect(codeToCopy(buttons(after)[0]!)).toBe('const a = 1')
  })

  it('keeps a comment’s marks on the same characters, in every theme', async () => {
    const element = root(
      '<pre><code class="language-ts">const <mark data-comments="c1" data-places="c1/0">a = 1\nconst</mark> b = 2\n</code></pre>',
    )

    for (const theme of [THEME, 'pierre-light']) {
      await highlightCodeBlocks(element, theme)
      const marks = [...element.querySelectorAll<HTMLElement>('mark')]

      expect(marks.map(mark => mark.textContent).join('')).toBe('a = 1\nconst')
      for (const mark of marks) expect(mark.dataset).toMatchObject({ comments: 'c1', places: 'c1/0' })
      expect(element.querySelector('pre')!.textContent).toBe('const a = 1\nconst b = 2\n')
      expect(colored(element).length).toBeGreaterThan(1)
    }
  })

  it('keeps what changed marked', async () => {
    const element = root(
      '<pre><code class="language-ts">const a = <mark data-changed="">limitOf(token)</mark>\n</code></pre>',
    )
    await highlightCodeBlocks(element, THEME)

    const marks = [...element.querySelectorAll('mark[data-changed]')]
    expect(marks.map(mark => mark.textContent).join('')).toBe('limitOf(token)')
    expect(colored(element).length).toBeGreaterThan(1)
  })

  it('colors a block again in another theme', async () => {
    const element = root('<pre><code class="language-ts">const a = 1</code></pre>')
    await highlightCodeBlocks(element, THEME)
    const dark = element.querySelector('pre')!.innerHTML
    await highlightCodeBlocks(element, 'pierre-light-soft')
    expect(element.querySelector('pre')!.innerHTML).not.toBe(dark)
    expect(element.querySelector('pre')!.textContent).toBe('const a = 1')
  })

  it('keeps the theme asked for last, when an earlier call finishes after it', async () => {
    const code = '<pre><code class="language-ts">const a = 1</code></pre>'
    const expected = root(code)
    await highlightCodeBlocks(expected, THEME)

    // Its theme still has to load, so it finishes after the second call.
    const element = root(code)
    const earlier = highlightCodeBlocks(element, 'dracula')
    await highlightCodeBlocks(element, THEME)
    await earlier
    expect(element.innerHTML).toBe(expected.innerHTML)
  })
})
