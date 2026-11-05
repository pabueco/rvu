import { describe, expect, it } from 'vitest'
import { clampSize, UI_ZOOM } from './displaySize'

describe('clampSize', () => {
  it('keeps a size inside its range', () => {
    expect(clampSize(UI_ZOOM.min - UI_ZOOM.step, UI_ZOOM)).toBe(UI_ZOOM.min)
    expect(clampSize(UI_ZOOM.max + UI_ZOOM.step, UI_ZOOM)).toBe(UI_ZOOM.max)
    expect(clampSize(UI_ZOOM.default, UI_ZOOM)).toBe(UI_ZOOM.default)
  })
})
