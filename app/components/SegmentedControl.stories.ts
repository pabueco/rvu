import preview from '../../.storybook/preview'
import { h, ref } from 'vue'
import SegmentedControl from './SegmentedControl.vue'

// Keeps its own pick, so clicking a segment moves the selection as in the app.
const meta = preview.meta({
  component: SegmentedControl,
  render: args => ({
    setup() {
      const value = ref(args.modelValue)
      return () =>
        h(SegmentedControl, {
          ...args,
          modelValue: value.value,
          'onUpdate:modelValue': (next: string) => (value.value = next),
        })
    },
  }),
})

export const Labels = meta.story({
  args: {
    modelValue: 'conversation',
    items: [
      { label: 'Conversation', value: 'conversation' },
      { label: 'Files', value: 'files' },
      { label: 'Stack', value: 'stack' },
    ],
  },
})

export const IconsAndDisabled = meta.story({
  args: {
    modelValue: 'remote',
    items: [
      { label: 'GitHub', value: 'remote', icon: 'i-lucide-cloud' },
      { label: 'Local', value: 'local', icon: 'i-lucide-laptop' },
      { label: 'Working tree', value: 'tree', icon: 'i-lucide-folder-git-2', disabled: true },
    ],
  },
})

export const FullWidth = meta.story({ args: { ...Labels.input.args, full: true } })
