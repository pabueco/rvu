import preview from '../../.storybook/preview'
import CodePath from './CodePath.vue'

const meta = preview.meta({ component: CodePath })

export const File = meta.story({ args: { path: 'app/components/settings/Dialog.vue' } })
export const Lines = meta.story({ args: { path: 'server/export.ts', lines: { start: 40, end: 48 } } })
