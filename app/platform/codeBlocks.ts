import { getFiletypeFromFileName, getSharedHighlighter } from '@pierre/diffs'
import type { Span } from '@core/views/textMatch'
import { CODE_HIGHLIGHTER } from '~/lib/codeDisplay'

const icon = (shapes: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${shapes}</svg>`

const COPY_ICON = icon(
  '<rect width="14" height="14" x="8" y="8" rx="2" ry="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>',
)

/** Longer blocks start folded, so a pasted log or payload doesn't push the rest of the thread away. */
const FOLD_AFTER_LINES = 20

const FOLDED = { icon: icon('<path d="m7 15 5 5 5-5"/><path d="m7 9 5-5 5 5"/>'), label: 'Expand code' }
const OPEN = { icon: icon('<path d="m7 20 5-5 5 5"/><path d="m7 4 5 5 5-5"/>'), label: 'Collapse code' }

/**
 * Adds a copy button to each code block in rendered markdown, and a fold button to a long one,
 * which starts folded. This works on the DOM rather than the HTML, so sanitized HTML isn't parsed
 * a second time. Buttons inside the `<pre>` would scroll away with long lines, hence the wrapper.
 * `opened` holds the code of the blocks opened by hand, which stay open when the same text renders again.
 */
export function addCodeBlockButtons(root: Element, opened: ReadonlySet<string>) {
  for (const pre of root.querySelectorAll('pre')) {
    const block = document.createElement('div')
    block.className = 'code-block'
    const actions = document.createElement('div')
    actions.className = 'code-actions'

    const copy = actionButton('code-copy', 'Copy code')
    copy.innerHTML = COPY_ICON
    actions.append(copy)

    pre.replaceWith(block)
    block.append(pre, actions)

    if (codeOf(pre).split('\n').length > FOLD_AFTER_LINES) {
      const fold = actionButton('code-fold', FOLDED.label)
      actions.prepend(fold)
      setFolded(block, fold, !opened.has(codeOf(pre)))
    }
  }
}

/** The theme each root's code was last asked for. A call whose theme had to load can finish after a later one. */
const askedTheme = new WeakMap<Element, string>()

/**
 * Colors each code block in rendered markdown with the Files tab's highlighter, in place of
 * whatever colors it came with. Blocks that already have their buttons can be colored again,
 * as the buttons sit outside the `<pre>`. Marks stay on their characters. The theme's text and background colors go on the
 * block as variables, for the stylesheet to choose between the theme's background and the app's.
 */
export async function highlightCodeBlocks(root: Element, theme: string) {
  askedTheme.set(root, theme)
  const highlighter = await getSharedHighlighter({
    themes: [theme],
    langs: [],
    preferredHighlighter: CODE_HIGHLIGHTER,
  })
  if (askedTheme.get(root) !== theme) return

  for (const pre of root.querySelectorAll('pre')) {
    const language = codeBlockLanguage(pre)
    const template = document.createElement('template')
    template.innerHTML = highlighter.codeToHtml(pre.textContent, { lang: language, theme })
    const highlighted = template.content.querySelector('pre')!

    // Plain text has nothing to color, and rewriting it would drop the links a bot's raw `<pre>` carries.
    if (language !== 'text') {
      const code = pre.querySelector('code') ?? pre
      const marks = marksIn(code)
      code.innerHTML = highlighted.querySelector('code')!.innerHTML
      for (const mark of marks) restoreMark(code, mark)
    }
    pre.style.setProperty('--code-theme-fg', highlighted.style.color)
    pre.style.setProperty('--code-theme-bg', highlighted.style.backgroundColor)
  }
}

/** One line of a file, colored as code in the file's language is everywhere, with `spans` in `<mark>`s. */
export async function codeLineHtml(text: string, path: string, theme: string, spans: Span[]): Promise<string> {
  const lang = getFiletypeFromFileName(path)
  const highlighter = await getSharedHighlighter({
    themes: [theme],
    langs: [lang],
    preferredHighlighter: CODE_HIGHLIGHTER,
  })

  const template = document.createElement('template')
  template.innerHTML = highlighter.codeToHtml(text, { lang, theme })
  const line = template.content.querySelector('.line') ?? template.content.querySelector('code')!

  const mark = document.createElement('mark')
  for (const { start, end } of spans) restoreMark(line, { element: mark, start, end })
  return line.innerHTML
}

/** A comment's mark in a block's code, as text offsets that outlast the elements around it. */
interface CodeMark {
  element: Element
  start: number
  end: number
}

function textNodesIn(code: Element): Text[] {
  const walker = document.createTreeWalker(code, NodeFilter.SHOW_TEXT)
  const nodes: Text[] = []
  while (walker.nextNode()) nodes.push(walker.currentNode as Text)
  return nodes
}

function marksIn(code: Element): CodeMark[] {
  return [...code.querySelectorAll('mark')].map(element => {
    const before = document.createRange()
    before.setStart(code, 0)
    before.setEndBefore(element)
    const start = before.toString().length

    return { element, start, end: start + element.textContent.length }
  })
}

/** Wraps the same characters again, in a copy of the mark for each piece of colored text it crosses. */
function restoreMark(code: Element, { element, start, end }: CodeMark) {
  let offset = 0

  for (const text of textNodesIn(code)) {
    const from = Math.max(start - offset, 0)
    const to = Math.min(end - offset, text.length)
    offset += text.length
    if (from >= to) continue

    const range = document.createRange()
    range.setStart(text, from)
    range.setEnd(text, to)
    range.surroundContents(element.cloneNode(false))
  }
}

/**
 * A fence's class, GitHub's class on the block around it, or a `lang` as GitHub gives languages it doesn't color.
 * GitHub names a scope, whose first part is the language: `source-ts`, `text-html-basic`, `source-css-scss`.
 */
export function codeBlockLanguage(pre: Element): string {
  const fence = pre.querySelector('code')?.className.match(/\blanguage-(\S+)/)
  const github = pre.closest('.highlight')?.className.match(/\bhighlight-(?:source|text)-([^\s-]+)/)
  return fence?.[1] ?? github?.[1] ?? pre.getAttribute('lang') ?? 'text'
}

/**
 * The block a click folds or unfolds: its fold button's, or a folded one clicked anywhere,
 * so it opens without finding the button first. Its copy button only copies.
 */
export function codeBlockToToggle(target: Element): Element | null {
  const block = target.closest('.code-block')
  if (!block || target.closest('.code-copy')) return null
  return target.closest('.code-fold') || block.hasAttribute('data-folded') ? block : null
}

/** Folds or unfolds a block, and notes it in `opened`. */
export function toggleCodeBlock(block: Element, opened: Set<string>) {
  const button = block.querySelector('.code-fold')
  const pre = block.querySelector('pre')
  if (!button || !pre) return

  const folded = !block.hasAttribute('data-folded')
  setFolded(block, button, folded)
  if (folded) opened.delete(codeOf(pre))
  else opened.add(codeOf(pre))
}

/** The code a copy button belongs to. GitHub's own copy of it only comes with some blocks. */
export function codeToCopy(button: Element): string | null {
  const pre = button.closest('.code-block')?.querySelector('pre')
  return (pre && codeOf(pre)) || null
}

/** The inline code a click landed on. Code in a block has its own button, and links and summaries keep their click. */
export function inlineCodeToCopy(target: Element): string | null {
  const code = target.closest('code')
  return code && !code.closest('pre, a, summary') ? code.textContent : null
}

/** A block's code, without the newline that ends it. */
function codeOf(pre: Element): string {
  return pre.textContent.replace(/\n$/, '')
}

function actionButton(className: string, label: string): HTMLButtonElement {
  const button = document.createElement('button')
  button.type = 'button'
  button.className = className
  setLabel(button, label)
  return button
}

function setFolded(block: Element, button: Element, folded: boolean) {
  const state = folded ? FOLDED : OPEN
  block.toggleAttribute('data-folded', folded)
  button.innerHTML = state.icon
  setLabel(button, state.label)
  button.setAttribute('aria-expanded', String(!folded))
}

function setLabel(button: Element, label: string) {
  button.setAttribute('title', label)
  button.setAttribute('aria-label', label)
}
