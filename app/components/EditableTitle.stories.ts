import preview from '../../.storybook/preview'
import { h } from 'vue'
import { userEvent, within } from 'storybook/test'
import UButton from '@nuxt/ui/components/Button.vue'
import EditableTitle from './EditableTitle.vue'

// The title shows `value`, as the headers that use it show their own text in its slot.
const meta = preview.meta({
  component: EditableTitle,
  args: { value: 'Faster invoice PDFs', editRequest: 0, tag: 'h2', editLabel: 'Edit title', fieldLabel: 'Title' },
  render: args => ({
    setup: () => () => h('div', { class: 'p-8 max-w-xl' }, [h(EditableTitle, args, () => args.value)]),
  }),
})

export const Shown = meta.story({})

export const Editing = meta.story({
  play: async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByLabelText('Edit title'))
  },
})

/** A second button after the pencil, which the stack's header has for a new name. */
export const WithRegenerate = meta.story({
  args: { editLabel: 'Rename the stack', fieldLabel: 'Stack name' },
  render: args => ({
    setup: () => () =>
      h('div', { class: 'p-8 max-w-xl' }, [
        h(EditableTitle, args, {
          default: () => args.value,
          actions: () =>
            h(UButton, {
              icon: 'i-lucide-sparkles',
              size: 'sm',
              variant: 'ghost',
              color: 'neutral',
              'aria-label': 'Regenerate the name',
              class: 'opacity-0 transition-opacity group-hover/title:opacity-100 focus-visible:opacity-100',
            }),
        }),
      ]),
  }),
})
