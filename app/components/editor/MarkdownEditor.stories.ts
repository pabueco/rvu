import preview from '../../../.storybook/preview'
import { h, ref } from 'vue'
import MarkdownEditor from './MarkdownEditor.vue'

const meta = preview.meta({
  component: MarkdownEditor,
  render: args => ({
    setup() {
      const text = ref(args.modelValue)
      return () =>
        h('div', { class: 'max-w-xl' }, [
          h(MarkdownEditor, {
            ...args,
            modelValue: text.value,
            'onUpdate:modelValue': (next: string) => (text.value = next),
          }),
        ])
    },
  }),
  args: {
    modelValue: '',
    placeholder: 'Reply…',
    mentions: [
      { login: 'anna-k', name: 'Anna K.' },
      { login: 'jonas', name: null },
    ],
    participants: ['anna-k'],
  },
})

export const Empty = meta.story({})
export const Written = meta.story({
  args: { modelValue: 'Could this read the expiry from the session itself?\n\n```ts\nsession.expiresAt\n```' },
})
export const ReadOnly = meta.story({
  args: { modelValue: 'Sent while offline. It goes out on reconnect.', readOnly: true },
})
