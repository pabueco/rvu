import preview from '../../../.storybook/preview'
import ReviewBadge from './ReviewBadge.vue'

const meta = preview.meta({ component: ReviewBadge })

export const Approved = meta.story({ args: { state: 'APPROVED' } })
export const ChangesRequested = meta.story({ args: { state: 'CHANGES_REQUESTED' } })
export const Commented = meta.story({ args: { state: 'COMMENTED' } })
export const Dismissed = meta.story({ args: { state: 'DISMISSED' } })
