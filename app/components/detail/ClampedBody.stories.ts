import preview from '../../../.storybook/preview'
import { h, ref } from 'vue'
import ClampedBody from './ClampedBody.vue'

const long = Array.from(
  { length: 12 },
  (_, i) => `<p>Paragraph ${String(i + 1)}: the settings page moves to the new grid, section by section.</p>`,
).join('')

const meta = preview.meta({
  component: ClampedBody,
  render: args => ({
    setup() {
      const showsAll = ref(args.showsAll)
      return () =>
        h(ClampedBody, {
          ...args,
          showsAll: showsAll.value,
          'onUpdate:showsAll': (next: boolean) => (showsAll.value = next),
        })
    },
  }),
  args: { html: long, showsAll: false },
})

export const Clamped = meta.story({ args: { clamped: true } })
export const Short = meta.story({ args: { clamped: true, html: '<p>Nice and small. Ship it.</p>' } })
export const Unclamped = meta.story({ args: { clamped: false } })
