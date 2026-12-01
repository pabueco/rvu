import preview from '../../../.storybook/preview'
import { hoursAgo } from '../../../.storybook/fixtures'
import ReviewerFaces from './ReviewerFaces.vue'

const meta = preview.meta({ component: ReviewerFaces })

export const OneApproval = meta.story({
  args: { people: [{ name: 'anna-k', kind: 'user', state: 'approved', at: hoursAgo(3) }] },
})

export const Mixed = meta.story({
  args: {
    people: [
      { name: 'anna-k', kind: 'user', state: 'approved', at: hoursAgo(3) },
      { name: 'jonas', kind: 'user', state: 'changes_requested', at: hoursAgo(1) },
      { name: 'lee-wong', kind: 'user', state: 'commented', at: hoursAgo(2) },
      { name: 'acme/web', kind: 'team', state: 'requested', at: hoursAgo(5) },
    ],
  },
})

export const ManyWaiting = meta.story({
  args: {
    people: ['anna-k', 'jonas', 'lee-wong', 'mira', 'tom'].map(name => ({
      name,
      kind: 'user' as const,
      state: 'requested' as const,
      at: hoursAgo(4),
    })),
  },
})
