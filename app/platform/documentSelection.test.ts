// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest'
import { renderDocument } from '~/lib/documentMarkdown'
import { highlightCodeBlocks } from './codeBlocks'
import { selectionToSource } from './documentSelection'
import { sanitizeHtml } from './sanitize'

beforeEach(() => document.body.replaceChildren())

function show(text: string): HTMLElement {
  const root = document.createElement('div')
  root.innerHTML = sanitizeHtml(renderDocument(text, '/docs/plan.md').html)
  document.body.append(root)
  return root
}

/** The text node holding `words`, and where they start in it. */
function find(root: Node, words: string): { node: Text; index: number } {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
    const index = node.data.indexOf(words)
    if (index !== -1) return { node, index }
  }
  throw new Error(`“${words}” isn’t in the text`)
}

/** From the start of `first` to the end of `last`, as dragging across them selects. */
function drag(root: Element, first: string, last = first): Range {
  const from = find(root, first)
  const to = find(root, last)
  const range = document.createRange()
  range.setStart(from.node, from.index)
  range.setEnd(to.node, to.index + last.length)
  return range
}

function picked(text: string, root: Element, range: Range): string | null {
  const source = selectionToSource(range, root, text)
  return source && text.slice(source.start, source.end)
}

describe('selectionToSource', () => {
  it('gives the words picked inside a plain paragraph', () => {
    const text = '# Plan\n\nCounted in Redis with a window.'
    const root = show(text)

    expect(picked(text, root, drag(root, 'Redis'))).toBe('Redis')
  })

  it('leaves the markup before a start inside it out', () => {
    const text = 'Each **token** gets 10 exports.'
    const root = show(text)

    expect(picked(text, root, drag(root, 'token', 'exports.'))).toBe('token** gets 10 exports.')
    expect(picked(text, root, drag(root, 'ken', 'gets'))).toBe('ken** gets')
  })

  it('keeps the backslash of an escaped character', () => {
    const text = 'Say \\*loud\\* now.'
    const root = show(text)

    expect(picked(text, root, drag(root, 'Say *loud'))).toBe('Say \\*loud')
    expect(picked(text, root, drag(root, '*'))).toBe('\\*')
  })

  it('keeps both backticks of inline code picked to its end', () => {
    const text = 'The limit lives in `rateLimit.ts` now.'
    const root = show(text)

    expect(picked(text, root, drag(root, 'lives', 'rateLimit.ts'))).toBe('lives in `rateLimit.ts`')
    expect(picked(text, root, drag(root, 'rateLimit.ts'))).toBe('`rateLimit.ts`')
    expect(picked(text, root, drag(root, 'Limit.ts', 'now'))).toBe('Limit.ts` now')
  })

  it('ends with the paragraph a triple click picked, though its range ends in the next one', () => {
    const text = 'First *one*.\n\nSecond one.'
    const root = show(text)
    const range = drag(root, 'First ')
    range.setEnd(root.querySelectorAll('p')[1]!, 0)

    expect(picked(text, root, range)).toBe('First *one*.')
  })

  it('takes no backtick when it starts or ends right beside inline code', () => {
    const text = 'Set `limit` to ten.'
    const root = show(text)
    const code = find(root, 'limit')
    const after = drag(root, ' to ten')
    after.setStart(code.node, 'limit'.length)
    const before = drag(root, 'Set ')
    before.setEnd(code.node, 0)

    expect(picked(text, root, after)).toBe(' to ten')
    expect(picked(text, root, before)).toBe('Set ')
  })

  it('gives the lines picked in a highlighted code block', async () => {
    const text = '```ts\nconst a = 1\nconst b = 2\nconst c = 3\n```'
    const root = show(text)
    await highlightCodeBlocks(root, 'pierre-dark-soft')
    const tokens = [...root.querySelectorAll('pre *')].filter(element => element.children.length === 0)
    const range = document.createRange()
    const from = find(root, 'b')
    range.setStart(from.node, from.index)
    const to = find(root, '3')
    range.setEnd(to.node, to.index + 1)

    expect(tokens.length).toBeGreaterThan(3)
    expect(picked(text, root, range)).toBe('b = 2\nconst c = 3')
  })

  it('is null when no text of the document was picked', () => {
    const text = '# Plan\n\nBody.'
    const root = show(text)
    const title = document.createElement('h1')
    title.textContent = 'Plan'
    root.before(title)

    expect(picked(text, root, drag(title, 'Plan'))).toBeNull()
  })
})
