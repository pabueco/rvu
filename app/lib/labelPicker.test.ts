import { describe, expect, it } from 'vitest'
import { pickerLabels } from './labelPicker'

const bug = { id: 'L1', name: 'bug', color: 'd73a4a' }
const docs = { id: 'L2', name: 'docs', color: '0075ca' }
const offered = [
  { ...bug, description: "Something isn't working" },
  { ...docs, description: null },
  { id: 'L3', name: 'frontend', color: '1d76db', description: null },
]

describe('pickerLabels', () => {
  it('lists the labels set at open first, then the rest, once each', () => {
    expect(pickerLabels([docs], offered).map(l => l.id)).toEqual(['L2', 'L1', 'L3'])
  })

  it('takes the description of a label set at open from what the repo offers', () => {
    expect(pickerLabels([bug], offered)[0]).toEqual(offered[0])
  })

  it("lists the PR's own labels before the repo's arrive", () => {
    expect(pickerLabels([bug], undefined)).toEqual([{ ...bug, description: null }])
  })

  it('keeps a label the repo no longer offers, so it can be taken off', () => {
    const gone = { id: 'L9', name: 'old', color: 'ededed' }
    expect(pickerLabels([gone], offered).map(l => l.id)).toEqual(['L9', 'L1', 'L2', 'L3'])
  })
})
