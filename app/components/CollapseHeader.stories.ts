import preview from '../../.storybook/preview'
import { h } from 'vue'
import CollapseHeader from './CollapseHeader.vue'

const meta = preview.meta({
  component: CollapseHeader,
  render: args => () => h(CollapseHeader, args, () => 'Checks'),
})

export const Open = meta.story({ args: { collapsed: false } })
export const Collapsed = meta.story({ args: { collapsed: true } })
export const ChevronAtEnd = meta.story({ args: { collapsed: false, chevronEnd: true } })
