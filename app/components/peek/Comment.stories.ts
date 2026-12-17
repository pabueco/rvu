import preview from '../../../.storybook/preview'
import { API, longComment, snapshotOf, snapshots, threads, WEB } from '../../../.storybook/fixtures'
import { inFrame } from '../../../.storybook/frame'
import { withWorkspace } from '../../../.storybook/workspace'
import Comment from './Comment.vue'

const { rateLimit } = snapshotOf
const commentsIn = (threadKey: string) =>
  rateLimit.events.filter(event => event.threadKey === threadKey && event.kind === 'comment')

const asked = commentsIn(threads.rateCode.key)[0]!
const inTheConversation = commentsIn(threads.rateMain.key)[0]!

const meta = preview.meta({
  component: Comment,
  decorators: [inFrame('w-[30rem] text-sm'), withWorkspace({ repos: [WEB, API], snapshots })],
  args: { snapshot: rateLimit, comment: asked },
})

export const OnCode = meta.story()

export const Resolved = meta.story({
  args: {
    snapshot: {
      ...rateLimit,
      threads: rateLimit.threads.map(thread => ({ ...thread, isResolved: thread.kind === 'code' })),
    },
  },
})

export const InTheConversation = meta.story({ args: { comment: inTheConversation } })
export const Long = meta.story({ args: { comment: longComment } })
