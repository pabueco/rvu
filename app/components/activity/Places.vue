<script setup lang="ts">
import type { StackSpan } from '@core/views/activityLines'

// The places of the PRs one line covers in a stack, as its heading names them: "#2 #3".
const props = defineProps<{ places: StackSpan['places'] }>()

const { snapshots } = useWorkspace()

/** Each place with its PR, for the tooltip. A PR no longer kept has none to show. */
const shown = computed(() =>
  props.places.flatMap(({ prKey, place }) => {
    const pr = snapshots.value.get(prKey)?.pr
    return pr ? [{ prKey, place, pr }] : []
  }),
)

/** Three or more places in a row read as their ends, "#1 – #22", so a restack stays short. */
const run = computed(() => {
  const list = shown.value
  const inRow = list.every((item, index) => index === 0 || item.place === list[index - 1]!.place + 1)
  if (list.length < 3 || !inRow) return null
  return { first: list[0]!, last: list.at(-1)! }
})
</script>

<template>
  <span v-if="run" class="flex items-center gap-1">
    <StackPlace :place="run.first.place" :pr="run.first.pr" />
    <span class="text-dimmed">–</span>
    <StackPlace :place="run.last.place" :pr="run.last.pr" />
  </span>
  <span v-else class="flex flex-wrap items-center gap-1">
    <StackPlace v-for="item in shown" :key="item.prKey" :place="item.place" :pr="item.pr" />
  </span>
</template>
