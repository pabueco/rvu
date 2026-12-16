import { fireEvent, userEvent, within } from 'storybook/test'
import type { DocumentComment } from '@core/documents/comments'
import preview from '../../../.storybook/preview'
import { documents, documentTexts, minutesAgo, planComments, withWordsDeleted } from '../../../.storybook/fixtures'
import { inFrame } from '../../../.storybook/frame'
import { withWorkspace } from '../../../.storybook/workspace'
import { useCommentWriting } from '~/composables/useCommentWriting'
import { useDocumentComments } from '~/composables/useDocumentComments'
import DocumentsReader from './Reader.vue'

/** The reader with these comments on its plan, the one named standing out. */
const commented = (documentComments: DocumentComment[], selected: string | null = null) =>
  withWorkspace({
    documents,
    documentTexts,
    documentComments,
    selection: { kind: 'document', id: 'doc-rate-limit' },
    setup: () => {
      useDocumentComments().selectedId.value = selected
    },
  })

const { unsent, onStep, onTwoPlaces, onParagraphs, resolved } = planComments

/** Selects the words as dragging over them does. They have to be in one piece of the text. */
async function pickWords(canvas: HTMLElement, words: string) {
  const piece = await within(canvas).findByText(content => content.includes(words))
  const start = piece.textContent.indexOf(words)
  window.getSelection()!.setBaseAndExtent(piece.firstChild!, start, piece.firstChild!, start + words.length)
  await fireEvent.mouseUp(piece)
}

// In the reader, which renders the text these comments are on.
const meta = preview.meta({
  component: DocumentsReader,
  parameters: { layout: 'fullscreen' },
  args: { documentId: 'doc-rate-limit', full: true },
})

export const WithComments = meta.story({
  decorators: [commented([unsent, onTwoPlaces, onParagraphs, resolved]), inFrame('w-[1160px] h-[860px]')],
})

export const SelectedOnTwoPlaces = meta.story({
  decorators: [commented([unsent, onTwoPlaces, onParagraphs], onTwoPlaces.id), inFrame('w-[1160px] h-[860px]')],
})

export const WholeParagraphs = meta.story({
  decorators: [commented([onParagraphs], onParagraphs.id), inFrame('w-[1160px] h-[860px]')],
})

export const InlineWhenNarrow = meta.story({
  args: { full: false },
  decorators: [commented([unsent, onTwoPlaces, onParagraphs], onTwoPlaces.id), inFrame('w-[640px] h-[800px]')],
})

/** The card follows the list item, not the whole list. */
export const InlineInAList = meta.story({
  args: { full: false },
  decorators: [commented([onStep], onStep.id), inFrame('w-[640px] h-[800px]')],
})

export const Selecting = meta.story({
  decorators: [commented([unsent, onTwoPlaces, onParagraphs]), inFrame('w-[1160px] h-[860px]')],
  play: async ({ canvasElement }) => {
    await pickWords(canvasElement, 'with a sliding window')
    await within(document.body).findByRole('button', { name: 'Add to…' })
  },
})

export const AddingToAComment = meta.story({
  decorators: [commented([unsent, onTwoPlaces, onParagraphs]), inFrame('w-[1160px] h-[860px]')],
  play: async ({ canvasElement }) => {
    await pickWords(canvasElement, 'with a sliding window')
    await userEvent.click(await within(document.body).findByRole('button', { name: 'Add to…' }))
  },
})

export const Writing = meta.story({
  decorators: [commented([unsent, onTwoPlaces, onParagraphs]), inFrame('w-[1160px] h-[860px]')],
  play: async ({ canvasElement }) => {
    await pickWords(canvasElement, 'with a sliding window')
    await userEvent.click(await within(document.body).findByRole('button', { name: 'Comment' }))
  },
})

/** What's being written stays until it's added or discarded, so there's no starting another. */
export const SelectingWhileWriting = meta.story({
  decorators: [commented([unsent, onTwoPlaces, onParagraphs]), inFrame('w-[1160px] h-[860px]')],
  play: async ({ canvasElement }) => {
    await within(canvasElement).findByText(content => content.includes('with a sliding window'))
    useDocumentComments().start('doc-rate-limit', planComments.onStep.places[0]!)
    useCommentWriting().updateDraft('doc-rate-limit', 'Is this still needed?')
    await within(canvasElement).findByText('Is this still needed?')
    await pickWords(canvasElement, 'with a sliding window')
  },
})

/** The agent deleted the words, so the card has none to point at. */
export const WordsDeleted = meta.story({
  decorators: [commented([withWordsDeleted(unsent), onTwoPlaces]), inFrame('w-[1160px] h-[860px]')],
})

const onboardingPath = documents[1]!.path
const onboardingPlan = documentTexts[onboardingPath]!

/** Colored as code, with the line that changed marked. */
export const ChangedInACodeBlock = meta.story({
  args: { documentId: 'doc-onboarding', full: false },
  decorators: [
    withWorkspace({
      documents: documents.map(doc =>
        doc.id === 'doc-onboarding' ? { ...doc, lastRound: { round: 1, copiedAt: minutesAgo(25) } } : doc,
      ),
      documentTexts: {
        [onboardingPath]: onboardingPlan.replace("scopes: ['repo']", "scopes: ['repo', 'read:org'], reason: repo"),
      },
      documentRounds: [{ documentId: 'doc-onboarding', round: 1, text: onboardingPlan, copiedAt: minutesAgo(25) }],
      selection: { kind: 'document', id: 'doc-onboarding' },
    }),
    inFrame('w-[780px] h-[800px]'),
  ],
})
