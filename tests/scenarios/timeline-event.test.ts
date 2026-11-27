import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import TimelineEvent from '~/components/detail/TimelineEvent.vue'

const push = {
  kind: 'pushes' as const,
  key: 'pushes:1',
  count: 3,
  forced: 0,
  at: '2026-01-01T00:00:00Z',
  approx: false,
  actor: 'anna',
  commit: 'abcdef1234',
}

describe('a timeline line', () => {
  it('reads as a sentence, with a space after who pushed', async () => {
    const line = mount(TimelineEvent, {
      props: { item: push, prKey: 'o/r#1', now: Date.now() },
      global: { stubs: { UIcon: true } },
    })
    expect(line.text()).toMatch(/^anna pushed 3 commits, now at abcdef1\s+· /)
  })

  it('names the inline comments a review left', () => {
    const inline = {
      kind: 'inline' as const,
      key: 'inline:r1',
      actor: 'anna',
      count: 3,
      at: push.at,
      reviewIds: ['r1'],
    }
    const line = mount(TimelineEvent, {
      props: { item: inline, prKey: 'o/r#1', now: Date.now() },
      global: { stubs: { UIcon: true, DetailInlineCommentsPopover: { template: '<span><slot /></span>' } } },
    })
    expect(line.text()).toMatch(/^anna left 3 inline comments\s+· /)
  })
})
