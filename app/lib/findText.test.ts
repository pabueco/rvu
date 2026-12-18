// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, onTestFinished } from 'vitest'
import { FIND_OPTIONS } from '@core/views/textMatch'
import {
  findRanges,
  firstOnScreen,
  followingIndex,
  indexFrom,
  markHits,
  openShadowRoots,
  selectionToFind,
} from './findText'

function texts(ranges: Range[]) {
  return ranges.map(range => range.toString())
}

function attachShadow(host: Element, html: string) {
  const shadow = host.attachShadow({ mode: 'open' })
  shadow.innerHTML = html
  return shadow
}

beforeEach(() => {
  document.body.innerHTML = ''
})

describe('findRanges', () => {
  it('finds every match, ignoring case', () => {
    document.body.innerHTML = '<p>Retry and retry</p>'

    expect(texts(findRanges(document.body, 'retry'))).toEqual(['Retry', 'retry'])
  })

  it('matches across inline formatting', () => {
    document.body.innerHTML = '<p>re<b>tr</b>y now</p>'

    const ranges = findRanges(document.body, 'retry')

    expect(texts(ranges)).toEqual(['retry'])
    expect(ranges[0]!.startContainer).not.toBe(ranges[0]!.endContainer)
  })

  it("ends a match exactly on a text node's edge", () => {
    document.body.innerHTML = '<p>a <b>retry</b> c</p>'

    const ranges = findRanges(document.body, 'retry')

    expect(texts(ranges)).toEqual(['retry'])
    expect(ranges[0]!.endContainer).toBe(document.querySelector('b')!.firstChild)
  })

  it('finds two matches across nodes in one block', () => {
    document.body.innerHTML = '<p>re<b>try</b> and ret<i>ry</i></p>'

    expect(texts(findRanges(document.body, 'retry'))).toEqual(['retry', 'retry'])
  })

  it('never joins two blocks', () => {
    document.body.innerHTML = '<p>re</p><p>try</p>'

    expect(findRanges(document.body, 'retry')).toEqual([])
  })

  it('skips inputs, textareas and editable content', () => {
    document.body.innerHTML =
      '<input value="retry"><textarea>retry</textarea>' +
      '<div contenteditable>retry</div><div id="static" contenteditable="false">retry</div>'

    const ranges = findRanges(document.body, 'retry')

    expect(ranges).toHaveLength(1)
    expect(ranges[0]!.startContainer.parentElement?.id).toBe('static')
  })

  it('searches open shadow roots', () => {
    document.body.innerHTML = '<div id="host"></div>'
    attachShadow(document.getElementById('host')!, '<div data-line="1"><span>re</span><span>try</span></div>')

    expect(texts(findRanges(document.body, 'retry'))).toEqual(['retry'])
  })

  it('follows slots in screen order', () => {
    document.body.innerHTML = '<div id="host"><p>retry two</p></div>'
    attachShadow(document.getElementById('host')!, '<div>retry one</div><slot></slot><div>retry three</div>')

    const ranges = findRanges(document.body, 'retry')

    expect(ranges.map(range => range.startContainer.textContent)).toEqual(['retry one', 'retry two', 'retry three'])
  })

  it('skips diff line numbers', () => {
    document.body.innerHTML = '<div id="host"></div>'
    attachShadow(
      document.getElementById('host')!,
      '<div data-gutter><span>80</span></div><div data-line="80">x = 80</div>',
    )

    expect(findRanges(document.body, '80')).toHaveLength(1)
  })

  it('skips elements marked data-find-skip', () => {
    document.body.innerHTML = '<div data-find-skip>retry</div><p>retry</p>'

    expect(findRanges(document.body, 'retry')).toHaveLength(1)
  })

  it('skips screen-reader-only text, styles and scripts', () => {
    document.body.innerHTML =
      '<span class="sr-only">retry</span><style>.retry {}</style><script>retry()</script><p>retry</p>'

    expect(findRanges(document.body, 'retry')).toHaveLength(1)
  })

  it("skips what isn't visible", () => {
    document.body.innerHTML = '<p class="folded">retry</p><p id="shown">retry</p>'

    const ranges = findRanges(document.body, 'retry', FIND_OPTIONS, element => !element.closest('.folded'))

    expect(ranges).toHaveLength(1)
    expect(ranges[0]!.startContainer.parentElement?.id).toBe('shown')
  })

  it('finds whole words when asked', () => {
    document.body.innerHTML = '<p>retry retryCount</p>'

    expect(texts(findRanges(document.body, 'retry', { wholeWord: true, matchCase: false }))).toEqual(['retry'])
  })

  it('returns nothing for a blank query', () => {
    document.body.innerHTML = '<p>retry</p>'

    expect(findRanges(document.body, '  ')).toEqual([])
  })
})

describe('findRanges in a split diff', () => {
  // jsdom doesn't lay out, so each match sits where its element's `data-top` and `data-left` say.
  beforeEach(() => {
    Range.prototype.getBoundingClientRect = function (this: Range) {
      const { top = '0', left = '0' } = this.startContainer.parentElement?.dataset ?? {}

      return { top: Number(top), left: Number(left) } as DOMRect
    }
  })

  afterEach(() => {
    Reflect.deleteProperty(Range.prototype, 'getBoundingClientRect')
  })

  /** Pierre's split layout: the old file's column, then the new file's, with a card slotted into a row. */
  function drawSplitDiff(deletions: string, additions: string) {
    document.body.innerHTML =
      '<p>retry before</p>' +
      '<div id="host"><div slot="card" data-top="120" data-left="0">retry card</div></div>' +
      '<p>retry after</p>'

    attachShadow(
      document.getElementById('host')!,
      '<pre data-diff-type="split">' +
        `<code data-code data-deletions>${deletions}</code>` +
        `<code data-code data-additions>${additions}</code>` +
        '</pre>',
    )
  }

  const lines = () => findRanges(document.body, 'retry').map(range => range.startContainer.textContent)

  it('steps row by row, counting an unchanged line once', () => {
    drawSplitDiff(
      '<div data-line data-line-type="change-deletion" data-top="100" data-left="0">retry old</div>' +
        '<div data-line-annotation><slot name="card"></slot></div>' +
        '<div data-line data-line-type="context" data-top="200" data-left="0">retry same</div>',
      '<div data-line data-line-type="change-addition" data-top="100" data-left="400">retry new</div>' +
        '<div data-line data-line-type="context" data-top="200" data-left="400">retry same</div>',
    )

    expect(lines()).toEqual(['retry before', 'retry old', 'retry new', 'retry card', 'retry same', 'retry after'])
  })

  it('places a match on a wrapped line by where it shows', () => {
    drawSplitDiff(
      '<div data-line data-line-type="change-deletion">' +
        '<span data-top="100" data-left="0">retry first</span> <span data-top="140" data-left="0">retry wrapped</span>' +
        '</div>',
      '<div data-line data-line-type="change-addition" data-top="100" data-left="400">retry new</div>' +
        '<div data-line data-line-type="change-addition" data-top="120" data-left="400">retry next</div>',
    )

    expect(lines()).toEqual(['retry before', 'retry first', 'retry new', 'retry next', 'retry wrapped', 'retry after'])
  })
})

describe('followingIndex', () => {
  const search = () => findRanges(document.body, 'retry')

  beforeEach(() => {
    document.body.innerHTML = '<p>a retry b <span>retry</span> c retry</p>'
  })

  it('keeps the match that starts where the previous one did', () => {
    const old = search()

    expect(followingIndex(search(), { range: old[1]!, index: 1 })).toBe(1)
  })

  it('moves to the match that followed a removed one', () => {
    const old = search()
    document.querySelector('span')!.textContent = 'gone'

    expect(followingIndex(search(), { range: old[1]!, index: 1 })).toBe(1)
  })

  it('clamps an index past the end to the last match', () => {
    const old = search()
    document.body.innerHTML = '<p>retry</p>'

    expect(followingIndex(search(), { range: old[2]!, index: 2 })).toBe(0)
  })

  it('starts at the first match without a previous one', () => {
    expect(followingIndex(search(), null)).toBe(0)
  })

  it('reports no match for no ranges', () => {
    expect(followingIndex([], null)).toBe(-1)
  })
})

describe('openShadowRoots', () => {
  it('includes nested shadow roots', () => {
    document.body.innerHTML = '<div id="outer"></div>'
    const outer = attachShadow(document.getElementById('outer')!, '<div id="inner"></div>')
    const inner = attachShadow(outer.getElementById('inner')!, '<p>x</p>')

    expect(openShadowRoots(document.body)).toEqual([outer, inner])
  })
})

describe('firstOnScreen', () => {
  function rangeAt(top: number) {
    const range = document.createRange()
    range.getBoundingClientRect = () => ({ top, bottom: top + 16, height: 16 }) as DOMRect
    return range
  }

  it('picks the first range fully inside the viewport', () => {
    expect(firstOnScreen([rangeAt(-50), rangeAt(120), rangeAt(900)], 800)).toBe(1)
  })

  it('falls back to the first range when none is on screen', () => {
    expect(firstOnScreen([rangeAt(-50), rangeAt(900)], 800)).toBe(0)
  })

  it('reports no match for no ranges', () => {
    expect(firstOnScreen([], 800)).toBe(-1)
  })
})

describe('markHits', () => {
  const hits = () => [...document.querySelectorAll('[data-find-hit]')].map(element => element.outerHTML)

  it('marks the element holding a match, such as a button’s label', () => {
    document.body.innerHTML = '<p>Checks <button><span>Run</span></button></p>'

    markHits(new Set(), findRanges(document.body, 'run'))

    expect(hits()).toEqual(['<span data-find-hit="">Run</span>'])
  })

  it('marks the element a match across inline formatting sits in', () => {
    document.body.innerHTML = '<p>re<b>tr</b>y now</p>'

    markHits(new Set(), findRanges(document.body, 'retry'))

    expect(hits()).toEqual(['<p data-find-hit="">re<b>tr</b>y now</p>'])
  })

  it('marks a match inside a shadow root', () => {
    document.body.innerHTML = '<div id="host"></div>'
    const shadow = attachShadow(document.getElementById('host')!, '<span>bothLabelsOff</span>')

    markHits(new Set(), findRanges(document.body, 'bothla'))

    expect(shadow.querySelector('span')!.hasAttribute('data-find-hit')).toBe(true)
  })

  it('moves the marks to the new matches, and clears them with none', () => {
    document.body.innerHTML = '<p><span>alpha</span> <span>beta</span></p>'

    const first = markHits(new Set(), findRanges(document.body, 'alpha'))
    const second = markHits(first, findRanges(document.body, 'beta'))

    expect(hits()).toEqual(['<span data-find-hit="">beta</span>'])

    markHits(second, [])

    expect(hits()).toEqual([])
  })
})

/** Selects `length` characters of `node`'s text from `start`, as a viewer dragging over it. */
function select(node: Node, start: number, length: number) {
  const range = document.createRange()
  range.setStart(node, start)
  range.setEnd(node, start + length)

  const selection = document.getSelection()!
  selection.removeAllRanges()
  selection.addRange(range)

  return selection
}

describe('selectionToFind', () => {
  it('takes the selected text, trimmed, with where it sits', () => {
    document.body.innerHTML = '<p>run the retry again</p>'
    const text = document.querySelector('p')!.firstChild!

    const found = selectionToFind(select(text, 7, 7), [])

    expect(found?.text).toBe('retry')
    expect(found?.start.startContainer).toBe(text)
    expect(found?.start.startOffset).toBe(7)
  })

  // WebKit's `getRangeAt` reports a selection in a shadow root at its host, so it's read
  // through `getComposedRanges`, which jsdom lacks and this adds as WebKit answers.
  it('finds where a selection in a shadow root really starts', () => {
    document.body.innerHTML = '<div id="host"></div>'
    const shadow = attachShadow(document.getElementById('host')!, '<span>call(retry)</span>')
    const code = shadow.querySelector('span')!.firstChild!
    const selection = select(document.body, 0, 1)
    // jsdom keeps one selection per document, so the stand-ins go once this test is done.
    onTestFinished(() => {
      Reflect.deleteProperty(selection, 'toString')
      Reflect.deleteProperty(selection, 'getComposedRanges')
    })
    Object.defineProperty(selection, 'toString', { value: () => 'retry', configurable: true })
    Object.defineProperty(selection, 'getComposedRanges', {
      value: ({ shadowRoots }: { shadowRoots: ShadowRoot[] }) =>
        shadowRoots.includes(shadow)
          ? [new StaticRange({ startContainer: code, startOffset: 5, endContainer: code, endOffset: 10 })]
          : [],
      configurable: true,
    })

    const found = selectionToFind(selection, [shadow])

    expect(found?.start.startContainer).toBe(code)
    expect(indexFrom(findRanges(document.body, 'retry'), found!.start)).toBe(0)
  })

  it('ignores a collapsed selection', () => {
    document.body.innerHTML = '<p>retry</p>'

    expect(selectionToFind(select(document.querySelector('p')!.firstChild!, 2, 0), [])).toBeNull()
  })

  // WebKit puts a line break between blocks in a selection's text; jsdom doesn't, so this uses one in the text.
  it('ignores a selection over several lines, which find never matches', () => {
    document.body.innerHTML = '<pre>one\ntwo</pre>'

    expect(selectionToFind(select(document.querySelector('pre')!.firstChild!, 0, 7), [])).toBeNull()
  })
})

describe('indexFrom', () => {
  it('picks the match where the selection starts', () => {
    document.body.innerHTML = '<p>retry, retry, retry</p>'
    const text = document.querySelector('p')!.firstChild!
    const ranges = findRanges(document.body, 'retry')

    expect(indexFrom(ranges, select(text, 7, 5).getRangeAt(0))).toBe(1)
  })

  it('picks the next match when the selection starts before one', () => {
    document.body.innerHTML = '<p>retry and retry</p>'
    const text = document.querySelector('p')!.firstChild!
    const ranges = findRanges(document.body, 'retry')

    expect(indexFrom(ranges, select(text, 6, 3).getRangeAt(0))).toBe(1)
  })

  it('skips matches in another tree and finds none after the last', () => {
    document.body.innerHTML = '<div id="host"></div><p>retry</p>'
    attachShadow(document.getElementById('host')!, '<span>retry</span>')
    const ranges = findRanges(document.body, 'retry')
    const end = document.createRange()
    end.setStart(document.querySelector('p')!.firstChild!, 5)

    expect(ranges).toHaveLength(2)
    expect(indexFrom(ranges, end)).toBe(-1)
  })
})
