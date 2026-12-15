import preview from '../../../.storybook/preview'
import { documents } from '../../../.storybook/fixtures'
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
