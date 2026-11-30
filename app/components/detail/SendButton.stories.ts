import preview from '../../../.storybook/preview'
import { fn } from 'storybook/test'
import SendButton from './SendButton.vue'

const comment = { id: 'comment', label: 'Comment', tooltip: 'Send now', run: fn() }
const queue = { id: 'queue', label: 'Send after next push', tooltip: 'Queue until the next push', run: fn() }

const meta = preview.meta({
  component: SendButton,
  args: { primary: comment, secondary: queue, resolveOnSend: false, busy: null, disabled: false, canDiscard: true },
})

export const Ready = meta.story({})
export const ResolvesOnSend = meta.story({ args: { resolveOnSend: true } })
export const CantResolve = meta.story({ args: { resolveOnSend: null } })
export const Sending = meta.story({ args: { busy: 'comment' } })
export const Empty = meta.story({ args: { disabled: true, canDiscard: false } })
