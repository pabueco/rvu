import preview from '../../.storybook/preview'
import FilePath from './FilePath.vue'

const meta = preview.meta({ component: FilePath })

export const Nested = meta.story({ args: { path: 'app/components/settings/Dialog.vue' } })
export const TopLevel = meta.story({ args: { path: 'README.md' } })
export const OneLine = meta.story({ args: { path: 'server/export.ts', lines: { start: 48, end: 48 } } })
