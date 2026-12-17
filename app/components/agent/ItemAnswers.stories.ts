import preview from '../../../.storybook/preview'
import { API, draftedItem, itemDraft, items, prs, snapshots } from '../../../.storybook/fixtures'
import { inFrame } from '../../../.storybook/frame'
import { withWorkspace } from '../../../.storybook/workspace'
import ItemAnswers from './ItemAnswers.vue'

const meta = preview.meta({
  component: ItemAnswers,
  decorators: [
    inFrame('w-[640px] p-4'),
    withWorkspace({ repos: [API], snapshots, selection: { kind: 'pr', prKey: prs.rateLimit.key }, prTab: 'agent' }),
  ],
  args: { item: items.cutOff },
})

export const NeedsYou = meta.story()

export const Agreed = meta.story({ args: { item: items.agreed } })

export const Dismissed = meta.story({ args: { item: items.dismissed } })

/** The note is still the user's. What the agent says is above, with the item. */
export const DoneByAnAgent = meta.story({ args: { item: items.doneByAgent } })

export const Drafted = meta.story({
  args: { item: draftedItem },
  decorators: [withWorkspace({ drafts: [itemDraft] })],
})

/** Points at no code and no comment, so there's nothing to comment on. */
export const NothingToCommentOn = meta.story({ args: { item: { ...items.anonymous, references: [] } } })
