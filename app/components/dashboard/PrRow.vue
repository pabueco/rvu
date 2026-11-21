<script setup lang="ts">
import { shortAgo } from '@core/domain/preview'
import type { StackPr } from '@core/views/stacks'
import { DASHBOARD_ROW } from '~/dashboardStyles'
import { PROGRESS_LABEL_CLASSES } from '~/progressStyles'

// A PR that isn't in a stack, on the Dashboard: on a stack row's columns, with its
// own status where a stack has its turn, and nothing where a stack has its strip.
const props = defineProps<{
  item: StackPr
  /** When PRs of several repos are listed together. */
  showRepo?: boolean
}>()
defineEmits<{ open: [] }>()
const { viewer, prLoad } = useWorkspace()
const now = useNow()

const about = computed(() => [
  ...(props.showRepo ? [props.item.pr.repo] : []),
  ...[props.item.title.type, props.item.title.scope].filter(Boolean),
].join(' · '))
const author = computed(() => {
  const login = props.item.pr.author?.login
  return login && login.toLowerCase() === viewer.value?.login.toLowerCase() ? 'You' : login ?? 'ghost'
})
const loading = computed(() => !props.item.loaded && !props.item.progress && prLoad.value[props.item.pr.key] === 'loading')
const updated = computed(() => shortAgo(props.item.pr.updatedAt, now.value))
</script>

<template>
  <div :class="[DASHBOARD_ROW, 'cursor-default hover:bg-elevated/50']" @click="$emit('open')">
    <span />
    <USkeleton v-if="loading" class="size-3.5 rounded-full" />
    <SidebarPrGlyph v-else :tone="item.progress?.tone ?? null" />

    <span class="min-w-0 space-y-0.5">
      <span class="flex min-w-0 items-baseline gap-2">
        <AppTooltip :text="item.pr.title">
          <button
            type="button"
            class="truncate text-left font-medium"
            :class="[item.pr.isDraft ? 'text-muted' : 'text-highlighted', { 'first-letter:uppercase': item.title.type }]"
            @click.stop="$emit('open')"
          >
            {{ item.title.description }}
          </button>
        </AppTooltip>
        <span v-if="about" class="truncate text-xs text-muted">{{ about }}</span>
      </span>
      <USkeleton v-if="loading" class="h-3 w-40" />
      <span
        v-else
        class="block truncate"
        :class="item.progress ? PROGRESS_LABEL_CLASSES[item.progress.tone] ?? 'text-muted' : 'text-dimmed'"
      >{{ item.progress?.label ?? '—' }}</span>
    </span>

    <span />

    <AppTooltip :text="author">
      <span class="flex">
        <DetailMessageAvatar :actor="item.pr.author" small />
      </span>
    </AppTooltip>

    <span class="flex text-xs">
      <SidebarPrSignals :item="item" checks-popover />
    </span>

    <span class="flex justify-center">
      <SidebarCountBadge v-if="item.needsYou" :count="item.needsYou" />
    </span>

    <span class="text-right text-xs text-muted tabular-nums">{{ updated }}</span>
  </div>
</template>
