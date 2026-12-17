<script setup lang="ts">
import { reporterName } from '@core/agents/reports'
import { shortAgo } from '@core/domain/preview'
import { reportHeading, type ReportEntry } from '@core/views/agentList'

/** A report's heading: its title and who wrote it, and what in it needs the user. The chevron opens its items. */
const props = defineProps<{ entry: ReportEntry; collapsed: boolean; selected: boolean }>()
defineEmits<{ select: []; toggle: [] }>()

const now = useNow()

const root = ref<HTMLElement | null>(null)
useScrollIntoView(root, () => props.selected)

const report = computed(() => props.entry.report)
const heading = computed(() => reportHeading(props.entry.items, props.collapsed))
const reporter = computed(() => reporterName(report.value))
const ago = computed(() => shortAgo(report.value.at, now.value))
const toggleLabel = computed(() => (props.collapsed ? 'Show its items' : 'Hide its items'))
// Right while collapsed, down while open.
const chevronClass = computed(() => ['size-3.5 transition-transform', props.collapsed ? '' : 'rotate-90'])
</script>

<template>
  <div
    ref="root"
    class="flex items-start rounded-md transition-colors"
    :class="selected ? 'list-item-selected' : 'hover:bg-elevated/50'"
  >
    <UButton
      icon="i-lucide-chevron-right"
      size="xs"
      variant="link"
      color="neutral"
      class="shrink-0 px-2 py-2"
      :ui="{ leadingIcon: chevronClass }"
      :aria-label="toggleLabel"
      :aria-expanded="!collapsed"
      @click="$emit('toggle')"
    />
    <button
      type="button"
      class="min-w-0 flex-1 py-1.5 pe-2 text-left text-sm"
      :aria-current="selected ? 'true' : undefined"
      @click="$emit('select')"
    >
      <span class="flex items-start gap-2">
        <span class="line-clamp-2 flex-1 font-semibold text-highlighted">{{ report.title }}</span>
        <span v-if="heading.important" class="font-semibold text-highlighted" role="img" aria-label="Important">!</span>
        <CountBadge v-if="heading.needsYou" :count="heading.needsYou" class="mt-0.5" />
      </span>
      <span class="mt-0.5 flex items-center gap-2 text-muted">
        <span class="flex-1 truncate">{{ reporter }}</span>
        <time :datetime="report.at" class="shrink-0 tabular-nums">{{ ago }}</time>
      </span>
    </button>
  </div>
</template>
