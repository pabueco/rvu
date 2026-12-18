// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  closestLine,
  drawnLines,
  expanderIn,
  findLine,
  holdingScroll,
  lineBelowExpander,
  lineInMiddle,
} from './diffRows'

// jsdom doesn't lay out, so each element sits where its `data-top` and `data-height` say.
beforeEach(() => {
  document.body.innerHTML = ''
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const { top = '0', height = '20' } = (this as HTMLElement).dataset
    return { top: Number(top), bottom: Number(top) + Number(height), height: Number(height) } as DOMRect
  })
})

afterEach(() => {
  vi.restoreAllMocks()
})

/** Pierre's markup in an open shadow root, as the diff draws it. */
function drawDiff(html: string): ShadowRoot {
  const host = document.createElement('diffs-container')
  document.body.append(host)
  const shadow = host.attachShadow({ mode: 'open' })
  shadow.innerHTML = html
  return shadow
}

const unified = (rows: string) => `<pre><code data-unified><div data-content>${rows}</div></code></pre>`
const split = (deletions: string, additions: string) =>
  '<pre data-diff-type="split">' +
  `<code data-deletions><div data-content>${deletions}</div></code>` +
  `<code data-additions><div data-content>${additions}</div></code>` +
  '</pre>'

const row = (line: number, type: string, top = 0, extra = '') =>
  `<div data-line="${line}" data-line-type="${type}" data-top="${top}" ${extra}>code</div>`

const summary = (lines: ReturnType<typeof drawnLines>) => lines.map(({ side, line }) => ({ side, line }))

describe('drawnLines', () => {
  it('reads a unified row as old only when it was removed', () => {
    const root = drawDiff(
      '<pre><code data-unified><div data-gutter><div data-column-number="6">6</div></div><div data-content>' +
        row(6, 'context', 0, 'data-alt-line="3"') +
        row(3, 'change-deletion', 20) +
        row(7, 'change-addition', 40) +
        '</div></code></pre>',
    )

    expect(summary(drawnLines(root))).toEqual([
      { side: 'new', line: 6 },
      { side: 'old', line: 3 },
      { side: 'new', line: 7 },
    ])
  })

  it('reads a split row by its column', () => {
    const root = drawDiff(
      split(row(4, 'context') + row(5, 'change-deletion'), row(4, 'context') + row(6, 'change-addition')),
    )

    expect(summary(drawnLines(root))).toEqual([
      { side: 'old', line: 4 },
      { side: 'old', line: 5 },
      { side: 'new', line: 4 },
      { side: 'new', line: 6 },
    ])
  })
})

describe('closestLine', () => {
  const root = () => drawDiff(unified(row(1, 'context', 0) + row(2, 'context', 20) + row(3, 'context', 40)))

  it('takes the line the height falls on', () => {
    expect(closestLine(drawnLines(root()), 25)?.line).toBe(2)
  })

  it('takes the nearest line when the height is past them all', () => {
    expect(closestLine(drawnLines(root()), 100)?.line).toBe(3)
  })

  it('has none without lines', () => {
    expect(closestLine([], 10)).toBeNull()
  })

  it('skips removed lines when asked for the new side', () => {
    const lines = drawnLines(
      drawDiff(unified(row(8, 'change-deletion', 0) + row(9, 'change-deletion', 20) + row(8, 'change-addition', 40))),
    )

    expect(
      summary([
        closestLine(
          lines.filter(l => l.side === 'new'),
          10,
        )!,
      ]),
    ).toEqual([{ side: 'new', line: 8 }])
  })
})

describe('lineBelowExpander', () => {
  const separator = (button: string, top = 100) =>
    `<div data-separator="line-info" data-expand-index="1" data-top="${top}" data-height="30">` +
    `<div data-separator-wrapper data-top="${top}"><div role="button" data-expand-button ${button} data-top="${top}"></div></div></div>`

  const buttonIn = (root: ShadowRoot) => root.querySelector('[data-expand-button]')!

  it('is the first line of the hunk below, for lines shown over it', () => {
    for (const button of ['data-expand-down', 'data-expand-both', 'data-expand-all-button']) {
      const root = drawDiff(
        unified(row(3, 'context', 80) + separator(button) + row(12, 'change-addition', 130) + row(13, 'context', 150)),
      )

      expect(lineBelowExpander(buttonIn(root))).toMatchObject({ side: 'new', line: 12 })
    }
  })

  it('is none for lines shown under the hunk above, which grow away from it already', () => {
    const root = drawDiff(unified(row(3, 'context', 80) + separator('data-expand-up') + row(12, 'context', 130)))

    expect(lineBelowExpander(buttonIn(root))).toBeNull()
  })

  it("takes the old side's row where the new side has a gap", () => {
    const root = drawDiff(
      split(
        separator('data-expand-down') + row(20, 'change-deletion', 130),
        separator('data-expand-down') + '<div data-content-buffer data-top="130"></div>' + row(25, 'context', 150),
      ),
    )

    expect(lineBelowExpander(buttonIn(root))).toMatchObject({ side: 'old', line: 20 })
  })

  it('is the first line below for a whole gap shown from the up button, as shift-click does', () => {
    const root = drawDiff(unified(row(3, 'context', 80) + separator('data-expand-up') + row(12, 'context', 130)))

    expect(lineBelowExpander(buttonIn(root), { wholeGap: true })).toMatchObject({ side: 'new', line: 12 })
  })

  it('is none after the last hunk', () => {
    const root = drawDiff(unified(row(3, 'context', 80) + separator('data-expand-all-button')))

    expect(lineBelowExpander(buttonIn(root))).toBeNull()
  })
})

describe('expanderIn', () => {
  const root = () =>
    drawDiff(
      unified(
        row(3, 'context', 80) +
          '<div data-separator="line-info" data-expand-index="1" data-top="100" data-height="30"><div data-separator-wrapper>' +
          '<div role="button" data-expand-button data-expand-down data-top="100"><svg data-icon></svg></div>' +
          '<div data-separator-content><span data-unmodified-lines data-top="100">43 unmodified lines</span></div>' +
          '</div></div>' +
          row(57, 'context', 130),
      ),
    )
  /** What a press goes through, from the pressed element up, as `composedPath` gives it. */
  const pathFrom = (element: Element) => {
    const path: Element[] = []
    for (let node: Element | null = element; node; node = node.parentElement) path.push(node)
    return path
  }

  it("is the button pressed, through the button's icon", () => {
    const icon = root().querySelector('[data-icon]')!

    expect(expanderIn(pathFrom(icon))?.hasAttribute('data-expand-down')).toBe(true)
  })

  it("is the hidden lines' count, which shows lines on both sides, so the hunk below is held", () => {
    const count = root().querySelector('[data-unmodified-lines]')!

    expect(expanderIn(pathFrom(count))).toBe(count)
    expect(lineBelowExpander(count)).toMatchObject({ side: 'new', line: 57 })
  })

  it('is none for a press on the code', () => {
    expect(expanderIn(pathFrom(root().querySelector('[data-line]')!))).toBeNull()
  })
})

describe('findLine', () => {
  const root = () =>
    drawDiff(
      unified(
        row(8, 'context', 0, 'data-alt-line="7"') +
          row(7, 'change-addition', 20) +
          row(6, 'context', 40, 'data-alt-line="5"') +
          row(6, 'change-deletion', 60),
      ),
    )

  it("finds a new line by its own number, not an unchanged row's old one", () => {
    expect(findLine(root(), { side: 'new', line: 7 })?.dataset.top).toBe('20')
  })

  it("finds a removed line on the old side, not an unchanged row's new one", () => {
    expect(findLine(root(), { side: 'old', line: 6 })?.dataset.top).toBe('60')
  })
})

describe('lineInMiddle', () => {
  /** A pane 200 high, so its middle is at 100, holding the file's diff. */
  function paneWith(rows: string, { fileDiff = true } = {}): HTMLElement {
    const pane = document.createElement('div')
    Object.defineProperty(pane, 'clientHeight', { value: 200 })
    const figure = document.createElement('figure')
    if (fileDiff) figure.dataset.fileDiff = ''
    pane.append(figure)
    document.body.append(pane)

    const host = document.createElement('diffs-container')
    figure.append(host)
    host.attachShadow({ mode: 'open' }).innerHTML = unified(rows)
    return pane
  }

  it('is the new line at the middle of the pane', () => {
    const pane = paneWith(row(30, 'context', 80) + row(31, 'context', 120))

    expect(lineInMiddle(pane)).toBe(30)
  })

  it('is the nearest new line when a removed one is in the middle', () => {
    const pane = paneWith(row(12, 'context', 40) + row(13, 'change-deletion', 90) + row(13, 'change-addition', 130))

    expect(lineInMiddle(pane)).toBe(13)
  })

  it("reads the file's own diff, not one in a comment card inside it", () => {
    const pane = paneWith(row(30, 'context', 80))
    const card = document.createElement('diffs-container')
    pane.querySelector('diffs-container')!.append(card)
    card.attachShadow({ mode: 'open' }).innerHTML = unified(row(99, 'context', 100))

    expect(lineInMiddle(pane)).toBe(30)
  })

  it("is none without the file's diff", () => {
    expect(lineInMiddle(paneWith(row(30, 'context', 80), { fileDiff: false }))).toBeNull()
  })
})

describe('holdingScroll', () => {
  it('scrolls by as much as the held line moved', () => {
    expect(holdingScroll({ heldTop: 300, rowTop: 400, paneTop: 100 })).toBe(100)
  })

  it('stops where the shown lines, which start where the held line was, would leave the pane', () => {
    expect(holdingScroll({ heldTop: 300, rowTop: 700, paneTop: 100 })).toBe(200)
  })

  it('lets the lines push down a line held above the top of the pane', () => {
    expect(holdingScroll({ heldTop: 90, rowTop: 500, paneTop: 100 })).toBe(0)
  })
})
