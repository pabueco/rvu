import { within } from 'storybook/test'
import preview from '../../../.storybook/preview'
import {
  documents,
  documentTexts,
  longDocument,
  longDocumentTexts,
  revisedComments,
  revisedPlanSeed,
} from '../../../.storybook/fixtures'
import { inFrame } from '../../../.storybook/frame'
import { withWorkspace } from '../../../.storybook/workspace'
import { useDocumentComments } from '~/composables/useDocumentComments'
import { useDocuments } from '~/composables/useDocuments'
import DocumentsPage from './Page.vue'

// The size the app gives full view: both panes, beside the sidebar.
const meta = preview.meta({
  component: DocumentsPage,
  decorators: [
    withWorkspace({ documents, documentTexts, selection: { kind: 'document', id: 'doc-rate-limit' } }),
    inFrame('w-[1160px] h-[800px]'),
  ],
  parameters: { layout: 'fullscreen' },
  args: { documentId: 'doc-rate-limit' },
})

export const FullView = meta.story({})

/** The agent revised the plan after round 1: what changed is yellow, and the comments say whose words did. */
export const Revised = meta.story({
  decorators: [
    withWorkspace({
      ...revisedPlanSeed,
      documentComments: Object.values(revisedComments),
      setup: () => {
        useDocumentComments().selectedId.value = revisedComments.unsent.id
      },
    }),
  ],
})

export const RevisedChangesOff = meta.story({
  decorators: [
    withWorkspace({
      ...revisedPlanSeed,
      documentComments: Object.values(revisedComments),
      setup: () => {
        useDocuments().changesShown.value = false
      },
    }),
  ],
})

/** Read down to the middle, where the contents mark the section on screen. */
export const LongDocument = meta.story({
  args: { documentId: longDocument.id },
  decorators: [
    withWorkspace({
      documents: [...documents, longDocument],
      documentTexts: longDocumentTexts,
      selection: { kind: 'document', id: longDocument.id },
    }),
  ],
  play: async ({ canvasElement }) => {
    const heading = await within(canvasElement).findByRole('heading', { name: 'Storage' })
    heading.scrollIntoView({ block: 'start' })
  },
})

/** Read to the end: the short last section is marked, though it never reaches the reading line. */
export const ReadToTheEnd = meta.story({
  args: { documentId: longDocument.id },
  decorators: [
    withWorkspace({
      documents: [...documents, longDocument],
      documentTexts: longDocumentTexts,
      selection: { kind: 'document', id: longDocument.id },
    }),
  ],
  play: async ({ canvasElement }) => {
    const article = await within(canvasElement).findByRole('article')
    const scroller = article.parentElement
    scroller?.scrollTo({ top: scroller.scrollHeight })
  },
})
