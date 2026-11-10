<script setup lang="ts">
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
const { prListDensity, selection } = useWorkspace()

// Reveals a PR opened from elsewhere, like the inbox. Only when the selection changes,
// so a stack the viewer collapses again stays that way.
watch(() => selection.value.kind === 'pr' ? selection.value.prKey : null, (prKey) => {
  if (prKey && props.stack.members.some(member => member.pr.key === prKey)) expand(key.value)
})
const { unread } = useActionRuns()
/** So a collapsed stack still shows that one of its PRs has news. */
const hasUnreadRun = computed(() => props.stack.members.some(member => unread.value.prs.has(member.pr.key)))
</script>

<template>
  <div>
    <SidebarCollapseHeader :collapsed="collapsed" chevron-end @toggle="toggle(key, collapsedByDefault)">
      <UIcon name="i-lucide-layers" class="size-3.5 shrink-0 text-success" />
      <span
        class="min-w-0 text-[13px] leading-tight font-medium text-default"
        :class="prListDensity === 'compact' ? 'truncate' : 'break-words'"
        :title="stack.title"
      >{{ stack.title }}</span>
      <span class="shrink-0 rounded bg-elevated px-1 text-[11px] text-muted tabular-nums">{{ stack.members.length }}</span>
      <span class="flex-1" />
      <UnreadDot v-if="hasUnreadRun" />
      <SidebarCountBadge v-if="stack.needsYou" :count="stack.needsYou" />
    </SidebarCollapseHeader>
    <div v-if="!collapsed" class="ml-[12px] border-l border-default pl-1.5">
      <SidebarPrRow v-for="member in stack.members" :key="member.pr.key" :item="member" nested />
    </div>
  </div>
</template>
