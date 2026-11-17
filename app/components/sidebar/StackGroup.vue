<script setup lang="ts">
import type { ProgressTone } from '@core/domain/prProgress'
import type { PrRole } from '@core/domain/roles'
import { collapseKeys } from '@core/views/collapseKeys'
import type { SidebarItem } from '@core/views/sidebar'

const props = defineProps<{
  stack: Extract<SidebarItem, { kind: 'stack' }>
  role: PrRole
  collapsedByDefault: boolean
}>()

const { isCollapsed, toggle, expand } = useCollapsed()
const key = computed(() => collapseKeys.sidebarStack(props.role, props.stack.key))
const collapsed = computed(() => isCollapsed(key.value, props.collapsedByDefault))
const { selection } = useWorkspace()

// Reveals a PR opened from elsewhere, like the inbox. Only when the selection changes,
// so a stack the viewer collapses again stays that way.
watch(() => selection.value.kind === 'pr' ? selection.value.prKey : null, (prKey) => {
  if (prKey && props.stack.members.some(member => member.pr.key === prKey)) expand(key.value)
})

// Colored like its least-advanced PR's glyph, so a stack says how far along it is
// even with its PRs out of sight.
const ICON_COLORS: Record<ProgressTone, string> = {
  action: 'text-warning',
  ready: 'text-success',
  done: 'text-success',
  blocked: 'text-caution',
  draft: 'text-dimmed',
  waiting: 'text-muted',
}
const iconColor = computed(() => props.stack.tone ? ICON_COLORS[props.stack.tone] : 'text-muted')

const { unread } = useActionRuns()
/** So a collapsed stack still shows that one of its PRs has news. */
const hasUnreadRun = computed(() => props.stack.members.some(member => unread.value.prs.has(member.pr.key)))
</script>

<template>
  <div>
    <SidebarCollapseHeader :collapsed="collapsed" chevron-end @toggle="toggle(key, collapsedByDefault)">
      <UIcon name="i-lucide-layers" class="size-3.5 shrink-0" :class="iconColor" />
      <!-- A cut-off scope says nothing, so one that doesn't fit wraps out of sight. -->
      <span class="flex h-[18px] min-w-0 flex-1 flex-wrap items-baseline gap-x-1.5 overflow-hidden leading-[18px]">
        <span class="min-w-0 truncate text-[13px] font-medium text-toned" :title="stack.title">{{ stack.title }}</span>
        <span v-if="stack.scopes.length" class="text-xs text-muted">{{ stack.scopes.join(', ') }}</span>
      </span>
      <span class="shrink-0 text-xs text-muted tabular-nums">{{ stack.members.length }}</span>
      <!-- Open, its PRs say the same themselves. -->
      <template v-if="collapsed">
        <UnreadDot v-if="hasUnreadRun" />
        <SidebarCountBadge v-if="stack.needsYou" :count="stack.needsYou" />
      </template>
    </SidebarCollapseHeader>
    <div v-if="!collapsed" class="ml-[15px] border-l border-accented pl-1">
      <SidebarPrRow v-for="member in stack.members" :key="member.pr.key" :item="member" nested />
    </div>
  </div>
</template>
