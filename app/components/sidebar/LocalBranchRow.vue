<script setup lang="ts">
import { shortAgo } from '@core/domain/preview'
import type { LocalBranch } from '@core/domain/types'

const props = defineProps<{ branch: LocalBranch }>()
const { prListDensity } = useWorkspace()
const copy = useCopy()
const compact = computed(() => prListDensity.value === 'compact')

const now = ref(Date.now())
let timer: ReturnType<typeof setInterval> | undefined
onMounted(() => {
  timer = setInterval(() => {
    now.value = Date.now()
  }, 60_000)
})
onBeforeUnmount(() => clearInterval(timer))

const ago = (iso: string | null) => (iso ? shortAgo(iso, now.value) : null)
const created = computed(() => ago(props.branch.createdAt))
const updated = computed(() => ago(props.branch.updatedAt))

const tooltip = computed(() => {
  const { name, createdAt, updatedAt } = props.branch
  return [
    name,
    createdAt && `Created ${new Date(createdAt).toLocaleString()}`,
    updatedAt && `Updated ${new Date(updatedAt).toLocaleString()}`,
    'Click to copy the name',
  ]
    .filter(Boolean)
    .join('\n')
})
</script>

<template>
  <button
    type="button"
    class="w-full flex gap-2 rounded-md px-2 text-left leading-tight text-default hover:bg-elevated/50"
    :class="compact ? 'items-center py-1' : 'items-start py-1.5'"
    :title="tooltip"
    :aria-label="`Copy branch name ${branch.name}`"
    @click="copy(branch.name, 'branch name')"
  >
    <UIcon name="i-lucide-git-branch" class="size-3.5 shrink-0 text-muted" :class="compact ? '' : 'mt-px'" />

    <template v-if="compact">
      <span class="truncate flex-1 font-mono text-xs">{{ branch.name }}</span>
      <span v-if="updated" class="shrink-0 text-xs text-muted tabular-nums">{{ updated }}</span>
    </template>

    <span v-else class="flex-1 min-w-0 space-y-0.5">
      <span class="block truncate font-mono text-xs">{{ branch.name }}</span>
      <span v-if="created || branch.stats" class="flex items-center gap-2 whitespace-nowrap text-xs text-muted">
        <span v-if="created" class="min-w-0 truncate tabular-nums">created {{ created }} · updated {{ updated }}</span>
        <PrStats :stats="branch.stats" class="ms-auto shrink-0" />
      </span>
    </span>
  </button>
</template>
