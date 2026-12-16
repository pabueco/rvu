import { h } from 'vue'
import { userEvent, within } from 'storybook/test'
import preview from '../../../.storybook/preview'
import {
  documents,
  documentTexts,
  planComments,
  rateLimitPlan,
  revisedComments,
  revisedPlanSeed,
  withWordsDeleted,
} from '../../../.storybook/fixtures'
import { inFrame } from '../../../.storybook/frame'
import { withWorkspace } from '../../../.storybook/workspace'
import { useDocumentComments } from '~/composables/useDocumentComments'
import DocumentsComment from './Comment.vue'
import DocumentsNewComment from './NewComment.vue'

const meta = preview.meta({
  component: DocumentsComment,
  decorators: [
    withWorkspace({ documents, documentTexts, documentComments: Object.values(planComments) }),
    inFrame('w-[360px] p-4'),
  ],
  args: { comment: planComments.unsent, selected: false },
})

export const Unsent = meta.story({})

export const SentInRound1 = meta.story({ args: { comment: planComments.onTwoPlaces } })

export const OnTwoPlaces = meta.story({ args: { comment: planComments.onTwoPlaces, selected: true } })

export const Folded = meta.story({ args: { comment: planComments.resolved } })

export const Editing = meta.story({
  play: async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByLabelText('More'))
    await userEvent.click(await within(document.body).findByRole('menuitem', { name: 'Edit' }))
  },
})

const afterRevision = [withWorkspace({ ...revisedPlanSeed, documentComments: Object.values(revisedComments) })]

/** The agent rewrote its words, which is likely its answer. */
export const TextChanged = meta.story({ decorators: afterRevision, args: { comment: revisedComments.unsent } })

export const TextChangedOnTwoPlaces = meta.story({
  decorators: afterRevision,
  args: { comment: revisedComments.onTwoPlaces },
})

export const TextChangedFolded = meta.story({
  decorators: [
    ...afterRevision,
    withWorkspace({ setup: () => useDocumentComments().toggleFold(revisedComments.unsent.id) }),
  ],
  args: { comment: revisedComments.unsent },
})

export const Outdated = meta.story({
  decorators: afterRevision,
  args: { comment: withWordsDeleted(revisedComments.unsent) },
})

/** Its words went before the agent had it. */
export const UnsentAndOutdated = meta.story({ args: { comment: withWordsDeleted(planComments.unsent) } })

/** The card while a comment is being written, before it's one of the document's. */
export const NewComment = meta.story({
  render: () => () =>
    h(DocumentsNewComment, {
      draft: {
        documentId: 'doc-rate-limit',
        text: rateLimitPlan,
        places: planComments.unsent.places,
        body: 'Why sliding? A fixed window per minute is simpler to explain in the `429` message.',
      },
    }),
})
