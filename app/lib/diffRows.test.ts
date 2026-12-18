// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { closestLine, drawnLines, findLine, lineBelowExpander } from './diffRows'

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

  it('is none after the last hunk', () => {
    const root = drawDiff(unified(row(3, 'context', 80) + separator('data-expand-all-button')))

    expect(lineBelowExpander(buttonIn(root))).toBeNull()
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
