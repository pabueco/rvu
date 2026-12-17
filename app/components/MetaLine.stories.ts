import { h } from 'vue'
import preview from '../../.storybook/preview'
import { inFrame } from '../../.storybook/frame'
import MetaLine from './MetaLine.vue'

const facts = () => ['acme/api #112', '@jonas', '4 files', 'updated 5m ago'].map(fact => h('span', fact))

const meta = preview.meta({ component: MetaLine, render: () => () => h(MetaLine, null, facts) })

export const FactsOfAPr = meta.story({})

/** Too narrow for all of them: the last ones drop out, and no dot is left hanging. */
export const NoRoomForAll = meta.story({ decorators: [inFrame('w-[180px] p-2')] })
