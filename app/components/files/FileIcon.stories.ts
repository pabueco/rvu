import preview from '../../../.storybook/preview'
import FileIcon from './FileIcon.vue'

const meta = preview.meta({ component: FileIcon })

export const Added = meta.story({ args: { status: 'added' } })
export const Removed = meta.story({ args: { status: 'removed' } })
export const Modified = meta.story({ args: { status: 'modified' } })
export const Renamed = meta.story({ args: { status: 'renamed' } })
