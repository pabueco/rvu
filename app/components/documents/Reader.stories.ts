import { userEvent, within } from 'storybook/test'
import preview from '../../../.storybook/preview'
import { documents, documentTexts } from '../../../.storybook/fixtures'
import { inFrame } from '../../../.storybook/frame'
import { withWorkspace } from '../../../.storybook/workspace'
import { useDocuments } from '~/composables/useDocuments'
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

export const ContentsOpen = meta.story({
  play: async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByLabelText('Contents'))
  },
})
