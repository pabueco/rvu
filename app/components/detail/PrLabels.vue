<script setup lang="ts">
import type { Label } from '@core/domain/types'

// The PR's labels as dots in their GitHub colours, with their names on hover, and the
// button that opens the label picker. A quiet control, like the branch menu beside it.
const MAX_DOTS = 4

const { currentPr } = useWorkspace()
const commands = usePrCommands()

const labels = computed<Label[]>(() => currentPr.value?.labels ?? [])

const dots = computed(() => labels.value.slice(0, MAX_DOTS))
const more = computed(() => labels.value.length - dots.value.length)
const names = computed(() => labels.value.map(label => label.name).join(', ') || 'No labels')
const iconClass = computed(() => (labels.value.length ? undefined : 'text-dimmed'))

function apply(added: string[], removed: string[]) {
  if (currentPr.value) commands.setLabels(currentPr.value, added, removed)
}
</script>

<template>
  <LabelSelect v-if="currentPr" v-slot="{ open }" :repo="currentPr.repo" :chosen="currentPr.labels" @apply="apply">
    <AppTooltip :text="open ? undefined : names">
      <UButton
        as="span"
        size="sm"
        variant="ghost"
        color="neutral"
        trailing-icon="i-lucide-chevron-down"
        aria-label="Labels"
        class="-ms-1.5 text-toned"
        :ui="{ trailingIcon: 'text-dimmed' }"
      >
        <UIcon name="i-lucide-tag" class="size-4 shrink-0" :class="iconClass" />
        <span v-if="dots.length" class="flex items-center gap-0.5">
          <LabelDot v-for="label in dots" :key="label.id" :color="label.color" />
          <span v-if="more" class="ms-0.5 text-muted tabular-nums">+{{ more }}</span>
        </span>
      </UButton>
    </AppTooltip>
  </LabelSelect>
</template>
