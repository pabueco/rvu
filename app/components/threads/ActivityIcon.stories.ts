import preview from '../../../.storybook/preview'
import ActivityIcon from './ActivityIcon.vue'

const meta = preview.meta({ component: ActivityIcon })

export const ReviewRequested = meta.story({ args: { kind: 'review_requested' } })
export const Approved = meta.story({ args: { kind: 'approved' } })
export const ChangesRequested = meta.story({ args: { kind: 'changes_requested' } })
export const Mention = meta.story({ args: { kind: 'mention' } })
export const Reply = meta.story({ args: { kind: 'reply' } })
export const CodeChanged = meta.story({ args: { kind: 'code_changed' } })
