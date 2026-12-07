// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { addCodeBlockButtons, codeBlockToToggle, codeToCopy, inlineCodeToCopy, toggleCodeBlock } from './codeBlocks'

function render(html: string) {
  const root = document.createElement('div')
  root.innerHTML = html
  addCodeBlockButtons(root)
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

    toggleCodeBlock(block)
    expect(isFolded(root)).toBe(false)
    expect(fold.getAttribute('aria-label')).toBe('Collapse code')
    expect(fold.getAttribute('title')).toBe('Collapse code')
    expect(fold.getAttribute('aria-expanded')).toBe('true')

    toggleCodeBlock(block)
    expect(isFolded(root)).toBe(true)
    expect(fold.getAttribute('aria-label')).toBe('Expand code')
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

    toggleCodeBlock(root.querySelector('.code-block')!)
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
