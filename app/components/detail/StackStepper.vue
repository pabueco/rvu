<script setup lang="ts">
import { stackPosition, type StackPr } from '@core/views/stacks'

// Where the PR sits in its stack, and the way to its neighbours.
const { currentStack, currentPr } = useWorkspace()
const { stepPr } = useStacks()

const position = computed(() =>
  currentStack.value && currentPr.value ? stackPosition(currentStack.value, currentPr.value.key) : null,
)

const count = computed(() => (position.value ? `${position.value.place} / ${position.value.count}` : ''))

const spoken = computed(() => (position.value ? `${position.value.place} of ${position.value.count} in the stack` : ''))

const tip = (direction: string, neighbour: StackPr | null) =>
  neighbour ? `${direction}: #${neighbour.pr.number} ${neighbour.pr.title}` : direction

const downTip = computed(() => tip('Down the stack', position.value?.down ?? null))
const upTip = computed(() => tip('Up the stack', position.value?.up ?? null))
</script>

<template>
  <div v-if="position" class="flex shrink-0 items-center gap-1">
    <span class="me-1 text-sm text-muted tabular-nums" aria-hidden="true">{{ count }}</span>
    <span class="sr-only">{{ spoken }}</span>

    <AppTooltip shortcut="stackDown" :text="downTip" side="bottom">
      <UButton
        icon="i-lucide-arrow-down"
        size="sm"
        variant="ghost"
        color="neutral"
        aria-label="Down the stack"
        class="disabled:opacity-40"
        :disabled="!position.down"
        @click="stepPr('down')"
      />
    </AppTooltip>
    <AppTooltip shortcut="stackUp" :text="upTip" side="bottom">
      <UButton
        icon="i-lucide-arrow-up"
        size="sm"
        variant="ghost"
        color="neutral"
        aria-label="Up the stack"
        class="disabled:opacity-40"
        :disabled="!position.up"
        @click="stepPr('up')"
      />
    </AppTooltip>
  </div>
</template>
