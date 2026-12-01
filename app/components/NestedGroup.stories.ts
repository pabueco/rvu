import preview from '../../.storybook/preview'
import { h } from 'vue'
import { prs } from '../../.storybook/fixtures'
import { inFrame } from '../../.storybook/frame'
import CollapseHeader from './CollapseHeader.vue'
import NestedGroup from './NestedGroup.vue'
import PrGlyph from './PrGlyph.vue'

const members = [prs.sessionBanner, prs.refreshTokens, prs.sessionStore]

// A stack's header over its PRs, the shape the sidebar and the grouped inbox give it.
const meta = preview.meta({
  component: NestedGroup,
  decorators: [inFrame('w-[300px] p-2')],
  render: args => ({
    setup: () => () =>
      h(NestedGroup, args, {
        header: () =>
          h(CollapseHeader, { collapsed: !args.open, chevronEnd: true }, () => [
            h(PrGlyph, { tone: 'action' }),
            h('span', { class: 'truncate font-medium text-default' }, 'Stack #1'),
          ]),
        default: () =>
          members.map((pr, i) =>
            h(
              'div',
              { class: ['truncate rounded-md px-2 py-1 text-sm', i === 1 ? 'list-item-selected' : 'text-default'] },
              pr.title,
            ),
          ),
      }),
  }),
})

export const Open = meta.story({ args: { open: true } })

export const Collapsed = meta.story({ args: { open: false } })
