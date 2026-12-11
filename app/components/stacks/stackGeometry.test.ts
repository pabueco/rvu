import { describe, expect, it } from 'vitest'
import { laneX, placeStrip, railGeometry, rowY, stripHeight, stripPaths, widthOf } from './stackGeometry'

const pr = (key: string) => ({ kind: 'pr' as const, pr: { pr: { key } } })
const run = (...keys: string[]) => ({ kind: 'run' as const, prs: keys.map(key => ({ pr: { key } })) })

describe('widthOf', () => {
  it('gives a PR one slot', () => {
    expect(widthOf(pr('a'))).toBe(14)
  })

  it('grows a run with the digits of its count', () => {
    expect(widthOf(run('a', 'b', 'c'))).toBe(22 + 7)
    expect(widthOf(run(...Array.from({ length: 10 }, (_, i) => `p${i}`)))).toBe(22 + 14)
  })
})

describe('placeStrip', () => {
  it('places a lone main-line PR after the trunk', () => {
    const strip = placeStrip({ main: [pr('a')], branches: [] })

    expect(strip.placed).toHaveLength(1)
    expect(strip.placed[0]).toMatchObject({ key: 'a', left: 19, width: 14, row: 1 })
    expect(strip.mainRow).toBe(1)
    expect(strip.width).toBe(33)
    expect(stripHeight(strip.mainRow)).toBe(16)
  })

  it('leaves a gap between main-line marks', () => {
    const strip = placeStrip({ main: [pr('a'), pr('b')], branches: [] })

    expect(strip.placed[1]!.left).toBe(19 + 14 + 8)
  })

  it('is one slot wide without any marks', () => {
    expect(placeStrip({ main: [], branches: [] }).width).toBe(14)
  })

  it('moves the main line down a row for a side branch, which starts after its parent', () => {
    const strip = placeStrip({ main: [pr('a')], branches: [{ parentKey: 'a', marks: [pr('b')] }] })

    expect(strip.mainRow).toBe(2)
    expect(stripHeight(strip.mainRow)).toBe(36)
    expect(strip.placed[0]).toMatchObject({ key: 'a', row: 2 })
    expect(strip.placed[1]).toMatchObject({ key: 'b', row: 1, left: 19 + 14 + 8 })
    expect(strip.sides).toHaveLength(1)
  })

  it('starts a branch whose parent is not on the main line at the first slot, unconnected', () => {
    const strip = placeStrip({ main: [pr('a')], branches: [{ parentKey: 'gone', marks: [pr('b')] }] })

    expect(strip.placed[1]!.left).toBe(19)
    expect(strip.sides).toEqual([])
  })

  it('keeps two branches from overlapping', () => {
    const strip = placeStrip({
      main: [pr('a')],
      branches: [
        { parentKey: 'a', marks: [pr('b')] },
        { parentKey: 'a', marks: [pr('c')] },
      ],
    })
    const [, first, second] = strip.placed

    expect(second!.left).toBeGreaterThanOrEqual(first!.left + first!.width + 8)
  })

  it('sizes the strip to its rightmost edge', () => {
    const strip = placeStrip({ main: [pr('a'), run('b', 'c', 'd')], branches: [] })

    expect(strip.width).toBe(41 + 29)
  })
})

describe('stripPaths', () => {
  it('runs the trunk line to the first mark', () => {
    expect(stripPaths(placeStrip({ main: [pr('a')], branches: [] }))).toEqual(['M13 8 H17'])
  })

  it('joins neighbouring main-line marks, clear of both edges', () => {
    const paths = stripPaths(placeStrip({ main: [pr('a'), pr('b')], branches: [] }))

    expect(paths).toEqual(['M13 8 H17', `M${19 + 14 + 2} 8 H${41 - 2}`])
  })

  it('curves up out of the parent into a branch and joins the branch marks', () => {
    const paths = stripPaths(placeStrip({ main: [pr('a')], branches: [{ parentKey: 'a', marks: [pr('b'), pr('c')] }] }))

    expect(paths).toEqual([
      'M13 28 H17',
      // From the parent's center, up to the branch row, then along to the first mark.
      'M26 19 C26 8 26 8 39 8',
      `M${41 + 14 + 2} 8 H${63 - 2}`,
    ])
  })
})

describe('laneX and rowY', () => {
  it('moves a lane right per depth', () => {
    expect(laneX(0)).toBe(43)
    expect(laneX(2)).toBe(43 + 28)
  })

  it('centers a row in its height', () => {
    expect(rowY(0)).toBe(26)
    expect(rowY(2)).toBe(2 * 52 + 26)
  })
})

describe('railGeometry', () => {
  const member = (key: string, parentKey: string | null, branchDepth = 0) => ({ pr: { key }, parentKey, branchDepth })

  it('draws a lone PR up to the trunk', () => {
    expect(railGeometry([member('a', null)])).toEqual({ railWidth: 55, trunkY: 64, paths: ['M43 36 V59'] })
  })

  it('has only the trunk without members', () => {
    expect(railGeometry([])).toEqual({ railWidth: 55, trunkY: 12, paths: [] })
  })

  it('draws a PR straight up to its parent', () => {
    const { paths } = railGeometry([member('a', 'b'), member('b', null)])

    expect(paths[0]).toBe(`M43 ${rowY(0) + 10} V${rowY(1) - 10}`)
  })

  it('curves a side branch into its parent and widens the rail', () => {
    const { railWidth, paths } = railGeometry([member('a', 'b', 1), member('b', null)])
    const from = rowY(0) + 10
    const to = rowY(1) - 10

    expect(railWidth).toBe(69)
    expect(paths[0]).toBe(`M57 ${from} V${to - 12} C57 ${to - 2} 43 ${to - 8} 43 ${to}`)
  })

  it('treats a PR whose parent is not listed as a root', () => {
    const { paths } = railGeometry([member('a', 'gone')])

    expect(paths).toEqual(['M43 36 V59'])
  })

  it('rises to the row above', () => {
    const { paths } = railGeometry([member('a', null)], { fromAbove: true })

    expect(paths).toEqual(['M43 -16 V16', 'M43 36 V59'])
  })

  it('passes a side branch at the top to reach the main line', () => {
    const { paths } = railGeometry([member('a', 'b', 1), member('b', null)], { fromAbove: true })

    expect(paths[0]).toBe(`M43 -16 V${rowY(1) - 10}`)
  })

  it('adds nothing above without members', () => {
    expect(railGeometry([], { fromAbove: true }).paths).toEqual([])
  })
})
