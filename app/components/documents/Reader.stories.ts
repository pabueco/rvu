import { userEvent, within } from 'storybook/test'
import preview from '../../../.storybook/preview'
import {
  documents,
  documentTexts,
  planComments,
  revisedComments,
  revisedPlanSeed,
  temporaryDocument,
} from '../../../.storybook/fixtures'
import { inFrame } from '../../../.storybook/frame'
import { withWorkspace } from '../../../.storybook/workspace'
import { useDocuments } from '~/composables/useDocuments'
import { usePreferences } from '~/composables/usePreferences'
import DocumentsReader from './Reader.vue'

const meta = preview.meta({
  component: DocumentsReader,
  decorators: [
    withWorkspace({ documents, documentTexts, selection: { kind: 'folder', id: 'documents' } }),
    inFrame('w-[780px] h-[860px]'),
  ],
  parameters: { layout: 'fullscreen' },
  args: { documentId: 'doc-rate-limit', full: false },
})

export const BesideTheList = meta.story({})

export const WithCodeAndTable = meta.story({
  args: { documentId: 'doc-onboarding' },
  decorators: [withWorkspace({ setup: () => useDocuments().show('doc-onboarding') })],
})

export const FileMissing = meta.story({
  args: { documentId: 'doc-readme' },
  decorators: [withWorkspace({ setup: () => useDocuments().show('doc-readme') })],
})

/** Opened from a terminal: its menu offers to add it, and removing takes it from History. */
export const Temporary = meta.story({
  args: { documentId: temporaryDocument.id },
  decorators: [
    withWorkspace({
      documents: [...documents, temporaryDocument],
      setup: () => useDocuments().show(temporaryDocument.id),
    }),
  ],
  play: async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByLabelText('More'))
  },
})

export const ContentsOpen = meta.story({
  play: async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByLabelText('Contents'))
  },
})

const { unsent, onTwoPlaces, onParagraphs, resolved } = planComments

export const RevisedBesideTheList = meta.story({
  decorators: [withWorkspace({ ...revisedPlanSeed, documentComments: Object.values(revisedComments) })],
})

/** The marks and cards are gone, and the bar still counts them. */
export const CommentsHidden = meta.story({
  decorators: [
    withWorkspace({
      documentComments: [unsent, onTwoPlaces, onParagraphs],
      setup: () => void usePreferences().setDocumentMarksHidden(true),
    }),
  ],
})

/** The agent has had every comment, so Copy for agent waits for a new one. */
export const NothingToCopy = meta.story({
  decorators: [withWorkspace({ documentComments: [onTwoPlaces, resolved] })],
  play: async ({ canvasElement }) => {
    // The bar's, before the one on the card.
    await userEvent.click(within(canvasElement).getAllByLabelText('More')[0]!)
  },
})
