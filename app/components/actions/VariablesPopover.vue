<script setup lang="ts">
import { newestOpenPr } from '@core/domain/prStatus'
import type { PullRequest } from '@core/domain/types'

/** A variable's sample value is shown only when it has one, as the PR's own variables do. */
interface ListedVariable {
  name: string
  description: string
  value?: (pr: PullRequest) => string
}

const props = withDefaults(
  defineProps<{
    variables: readonly ListedVariable[]
    /** When the values reach the command. */
    filledIn?: string
  }>(),
  { filledIn: 'Set on every run' },
)
const emit = defineEmits<{ insert: [name: string] }>()

const { currentPr, snapshots } = useWorkspace()

/** The open PR, or the newest one, so the values are real ones. */
const samplePr = computed<PullRequest | null>(() => currentPr.value ?? newestOpenPr(snapshots.value.values()))

const sampleOf = (variable: ListedVariable) => (samplePr.value ? variable.value?.(samplePr.value) : undefined)

const variablesIntro = computed(() => {
  const shownFor =
    samplePr.value && props.variables.some(variable => variable.value) ? `, shown for #${samplePr.value.number}` : ''
  return `${props.filledIn}${shownFor}. Click one to add it.`
})
</script>

<template>
  <UPopover :content="{ align: 'end' }">
    <UButton icon="i-lucide-info" size="xs" variant="ghost" color="neutral" label="Variables" />
    <template #content>
      <div class="w-[30rem] max-w-[90vw] p-2 space-y-1">
        <p class="px-1 text-xs text-muted">
          {{ variablesIntro }}
        </p>
        <button
          v-for="variable in variables"
          :key="variable.name"
          type="button"
          class="w-full grid grid-cols-[auto_1fr] gap-x-3 rounded px-1 py-1 text-left text-xs hover:bg-elevated"
          @click="emit('insert', variable.name)"
        >
          <span class="font-mono text-highlighted">${{ variable.name }}</span>
          <span class="min-w-0 truncate text-right text-muted" :title="sampleOf(variable)">
            {{ variable.description }}
            <template v-if="sampleOf(variable)">
              · <span class="font-mono text-dimmed">{{ sampleOf(variable) }}</span>
            </template>
          </span>
        </button>
      </div>
    </template>
  </UPopover>
</template>
