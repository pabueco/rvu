<script setup lang="ts">
import type { PrRole } from '@core/domain/roles'
import { turnHeadline } from '@core/domain/stackTurn'
import { collapseKeys } from '@core/views/collapseKeys'
import type { SidebarStack } from '@core/views/sidebar'
import { progressLabelClass, stackIconClass } from '~/lib/progressStyles'

const props = defineProps<{
  stack: SidebarStack
  role: PrRole
  collapsedByDefault: boolean
}>()

const { isCollapsed, toggle, expand } = useCollapsed()
const { selection } = useWorkspace()
const { prListDensity } = usePreferences()
const { unread } = useActionRuns()

const key = computed(() => collapseKeys.sidebarStack(props.role, props.stack.key))
const collapsed = computed(() => isCollapsed(key.value, props.collapsedByDefault))
const compact = computed(() => prListDensity.value === 'compact')

// Reveals a PR opened from elsewhere, like the inbox. Only when the selection changes,
// so a stack the viewer collapses again stays that way.
watch(
  () => (selection.value.kind === 'pr' ? selection.value.prKey : null),
  prKey => {
    if (prKey && props.stack.members.some(member => member.pr.key === prKey)) expand(key.value)
  },
)

const lead = computed(() => props.stack.buckets[0] ?? null)
const iconColor = computed(() => stackIconClass(props.stack.tone))
const headlineClass = computed(() => progressLabelClass(props.stack.tone))

/** So a collapsed stack still shows that one of its PRs has news. */
const hasUnreadRun = computed(() => props.stack.members.some(member => unread.value.prs.has(member.pr.key)))
</script>

<template>
  <NestedGroup :open="!collapsed">
    <template #header>
      <button
        type="button"
        class="flex w-full gap-2 rounded-md px-2 text-left hover:bg-elevated/50"
        :class="compact ? 'items-center py-1' : 'items-start py-1.5'"
        :title="stack.title"
        :aria-expanded="!collapsed"
        @click="toggle(key, collapsedByDefault)"
      >
        <UIcon name="i-lucide-layers" class="size-3.5 shrink-0" :class="[iconColor, { 'mt-0.5': !compact }]" />
        <span class="flex min-w-0 flex-1 flex-col gap-0.5">
          <span class="flex items-center gap-2">
            <!-- A cut-off scope says nothing, so one that doesn't fit wraps out of sight. -->
            <span class="flex h-5 min-w-0 flex-1 flex-wrap items-baseline gap-x-1.5 overflow-hidden leading-5">
              <span class="min-w-0 truncate text-sm font-medium text-toned">{{ stack.title }}</span>
              <span v-if="stack.scopes.length" class="text-xs text-muted">{{ stack.scopes.join(', ') }}</span>
            </span>
            <span class="shrink-0 text-xs text-muted tabular-nums">{{ stack.members.length }}</span>
            <!-- Open, its PRs say the same themselves. -->
            <template v-if="compact && collapsed">
              <UnreadDot v-if="hasUnreadRun" />
              <CountBadge v-if="stack.needsYou" :count="stack.needsYou" />
            </template>
            <UIcon
              name="i-lucide-chevron-right"
              class="size-3 shrink-0 text-dimmed transition-transform"
              :class="{ 'rotate-90': !collapsed }"
            />
          </span>
          <span v-if="!compact" class="flex h-4 items-center gap-2 whitespace-nowrap text-xs">
            <span class="min-w-0 flex-1 truncate" :class="headlineClass">{{ lead ? turnHeadline(lead) : '' }}</span>
            <StackSignals :signals="stack" />
            <template v-if="collapsed">
              <UnreadDot v-if="hasUnreadRun" />
              <CountBadge v-if="stack.needsYou" :count="stack.needsYou" />
            </template>
          </span>
        </span>
      </button>
    </template>

    <SidebarPrRow v-for="member in stack.members" :key="member.pr.key" :item="member" nested />
  </NestedGroup>
</template>
