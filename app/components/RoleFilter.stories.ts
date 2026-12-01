import preview from '../../.storybook/preview'
import { h, ref } from 'vue'
import type { RoleFilter as Filter } from '@core/views/roleFilter'
import RoleFilter from './RoleFilter.vue'

const meta = preview.meta({
  component: RoleFilter,
  render: args => ({
    setup() {
      const value = ref(args.modelValue)
      return () =>
        h(RoleFilter, {
          ...args,
          modelValue: value.value,
          'onUpdate:modelValue': (next: Filter) => (value.value = next),
        })
    },
  }),
})

export const Counts = meta.story({
  args: { modelValue: 'all', counts: { all: 14, mine: 5, reviewing: 7, involved: 2 } },
})

export const NothingReviewing = meta.story({
  args: { modelValue: 'mine', counts: { all: 5, mine: 5, reviewing: 0, involved: 0 } },
})
