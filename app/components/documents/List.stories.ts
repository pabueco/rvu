import { userEvent, within } from 'storybook/test'
import preview from '../../../.storybook/preview'
import { documents, minutesAgo, planComments } from '../../../.storybook/fixtures'
import { inFrame } from '../../../.storybook/frame'
import { withWorkspace } from '../../../.storybook/workspace'
import DocumentsList from './List.vue'

const meta = preview.meta({
  component: DocumentsList,
  decorators: [inFrame('w-[380px] h-[600px]')],
  parameters: { layout: 'fullscreen' },
})

export const Empty = meta.story({})

export const ThreeDocuments = meta.story({ decorators: [withWorkspace({ documents })] })

/** One with unsent comments, one sent for a round, and one without any. */
export const WithComments = meta.story({
  decorators: [
    withWorkspace({
      documents: documents.map(doc =>
        doc.id === 'doc-onboarding' ? { ...doc, lastRound: { round: 1, copiedAt: minutesAgo(50) } } : doc,
      ),
      documentComments: [
        planComments.unsent,
        planComments.onParagraphs,
        { ...planComments.onTwoPlaces, documentId: 'doc-onboarding' },
      ],
    }),
  ],
})

/** Open offers the file picker, or a path to type or paste. */
export const OpenMenu = meta.story({
  decorators: [withWorkspace({ documents })],
  play: async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole('button', { name: 'Open' }))
  },
})
