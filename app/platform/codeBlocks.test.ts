// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { addCodeCopyButtons, codeToCopy } from './codeBlocks'

function render(html: string) {
  const root = document.createElement('div')
  root.innerHTML = html
  addCodeCopyButtons(root)
  return root
}

const buttons = (root: Element) => [...root.querySelectorAll('button.code-copy')]

describe('addCodeCopyButtons', () => {
  it.each([
    ['a plain block, as previews have', '<pre class="notranslate"><code class="notranslate">a\n</code></pre>', 'a'],
    ['GitHub\'s snippet wrapper', '<div class="snippet-clipboard-content overflow-auto" data-snippet-clipboard-copy-content="a"><pre><code>a</code></pre></div>', 'a'],
    ['a highlighted block', '<div class="highlight highlight-source-json"><pre>{<span class="pl-ent">"a"</span>: <span class="pl-c1">1</span>}</pre></div>', '{"a": 1}'],
  ])('copies the code of %s', (_name, html, code) => {
    const [button] = buttons(render(html))
    expect(codeToCopy(button!)).toBe(code)
  })

  it('gives each block its own button', () => {
    const root = render('<pre>one</pre><p>between</p><pre>two</pre>')
    expect(buttons(root).map(codeToCopy)).toEqual(['one', 'two'])
  })

  it('keeps the button out of the block, so it doesn\'t scroll with the code', () => {
    const root = render('<pre>one</pre>')
    expect(root.querySelector('pre')!.querySelector('button')).toBeNull()
    expect(root.querySelector('pre')!.textContent).toBe('one')
  })

  it('keeps the inside of a block\'s lines, only trimming the newline at its end', () => {
    const [button] = buttons(render('<pre>  one\n\n  two\n</pre>'))
    expect(codeToCopy(button!)).toBe('  one\n\n  two')
  })

  it('names what the button does', () => {
    expect(buttons(render('<pre>one</pre>'))[0]!.getAttribute('aria-label')).toBe('Copy code')
  })

  it.each([
    ['inline code', '<p><code>a</code></p>'],
    ['a suggested change', '<div class="blob-wrapper"><table><tr><td class="blob-code-inner">a</td></tr></table></div>'],
    ['no code', '<p>a</p>'],
  ])('adds nothing to %s', (_name, html) => {
    expect(buttons(render(html))).toEqual([])
  })
})

describe('codeToCopy', () => {
  it('finds nothing for a button that isn\'t next to a block', () => {
    const root = document.createElement('div')
    root.innerHTML = '<button class="code-copy">x</button>'
    expect(codeToCopy(root.querySelector('button')!)).toBeNull()
  })
})
