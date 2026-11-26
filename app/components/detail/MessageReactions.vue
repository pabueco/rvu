<script setup lang="ts">
import { REACTIONS, reactorsLabel } from '@core/domain/reactions'
import type { ConvEvent, ReactorLists } from '@core/domain/types'

/** A message's reactions as chips, which toggle the viewer's own and name who reacted. */
const props = defineProps<{ event: ConvEvent }>()

const { react, reactorsOf } = useMessageActions()

const chips = computed(() =>
  (props.event.reactions ?? []).map(reaction => ({
    ...reaction,
    ...REACTIONS.find(r => r.content === reaction.content)!,
  })),
)

const reactors = shallowRef<ReactorLists | null>(null)
const reactorsFailed = ref(false)
let latestReactors = 0

async function loadReactors() {
  const request = ++latestReactors
  reactorsFailed.value = false
  const lists = await reactorsOf(props.event)
  if (request !== latestReactors) return
  reactors.value = lists ?? reactors.value
  reactorsFailed.value = !lists
}

// Only once someone has looked. A pill being hovered would otherwise show the old names.
watch(
  () => props.event.reactions,
  () => {
    if (reactors.value) void loadReactors()
  },
)

function reactorsText(chip: (typeof chips.value)[number]) {
  if (!reactors.value) return reactorsFailed.value ? chip.label : 'Loading…'
  return reactorsLabel(reactors.value[chip.content] ?? [], chip.count) ?? chip.label
}
</script>

<template>
  <div v-if="chips.length" class="flex flex-wrap gap-1 pt-2">
    <AppTooltip v-for="chip in chips" :key="chip.content" :text="reactorsText(chip)">
      <!-- The tooltip goes on this, because a disabled button gets no pointer events. -->
      <span class="inline-flex" @pointerenter="loadReactors" @focusin="loadReactors">
        <!-- Without the right to react the chips still show the count, so they shouldn't look faded. -->
        <UButton
          size="xs"
          :color="chip.viewerReacted ? 'primary' : 'neutral'"
          :variant="chip.viewerReacted ? 'subtle' : 'outline'"
          class="rounded-full tabular-nums disabled:cursor-default disabled:opacity-100"
          :aria-label="`${chip.label}: ${chip.count}`"
          :aria-pressed="chip.viewerReacted"
          :disabled="!event.remote?.can.react"
          @click="react(event, chip.content)"
        >
          <span aria-hidden="true">{{ chip.emoji }}</span>
          <span>{{ chip.count }}</span>
        </UButton>
      </span>
    </AppTooltip>
  </div>
</template>
