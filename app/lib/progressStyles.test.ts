import { describe, expect, it } from 'vitest'
import { progressLabelClass, stackIconClass, stepToneClass } from './progressStyles'

describe('progressLabelClass', () => {
  it('colors what the viewer can act on', () => {
    expect(progressLabelClass('action')).toBe('font-medium text-warning')
    expect(progressLabelClass('ready')).toBe('font-medium text-success')
  })

  it('mutes the other tones and a missing one', () => {
    expect(progressLabelClass('waiting')).toBe('text-muted')
    expect(progressLabelClass(null)).toBe('text-muted')
    expect(progressLabelClass(undefined)).toBe('text-muted')
  })
})

describe('stackIconClass', () => {
  it('follows the tone', () => {
    expect(stackIconClass('blocked')).toBe('text-caution')
    expect(stackIconClass('draft')).toBe('text-dimmed')
  })

  it('is muted without a tone', () => {
    expect(stackIconClass(null)).toBe('text-muted')
    expect(stackIconClass(undefined)).toBe('text-muted')
  })
})

describe('stepToneClass', () => {
  it('colors each step tone by what it means', () => {
    expect(stepToneClass('approved')).toBe('text-success')
    expect(stepToneClass('changes')).toBe('text-caution')
    expect(stepToneClass('feedback')).toBe('text-warning')
    expect(stepToneClass('failing')).toBe('text-error')
    expect(stepToneClass('running')).toBe('text-warning')
    expect(stepToneClass('cancelled')).toBe('text-muted')
  })
})
