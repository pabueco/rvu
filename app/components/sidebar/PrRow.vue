<script setup lang="ts">
import { describeReviewers } from '@core/domain/reviewers'
import type { SidebarPr } from '@core/views/sidebar'
import { progressLabelClass } from '~/lib/progressStyles'

const props = defineProps<{ item: SidebarPr; nested?: boolean }>()
const { selection, select } = useWorkspace()
const { prListDensity } = usePreferences()
const { unread } = useActionRuns()
const hasUnreadRun = computed(() => unread.value.prs.has(props.item.pr.key))
const selected = computed(() => selection.value.kind === 'pr' && selection.value.prKey === props.item.pr.key)
const compact = computed(() => prListDensity.value === 'compact')
const tone = computed(() => props.item.progress?.tone ?? null)

// A stack's header names its scopes, so only a PR on its own shows one.
const scope = computed(() => (props.nested ? null : props.item.title.scope))

const titleClass = computed(() => ({
  'first-letter:uppercase': props.item.title.type,
  'text-muted': props.item.pr.isDraft,
}))
// The dot rides with the scope, so it wraps out of sight along with it.
const scopeLabel = computed(() => (props.item.progress ? `· ${scope.value}` : scope.value))

const reviewersTitle = computed(() => describeReviewers(props.item.progress?.people ?? []) || undefined)
</script>

<template>
  <!-- In a stack, a row starts on the stack's line, so its selection bar sits on it. -->
  <button
    type="button"
    class="relative flex gap-2 pe-2 text-left text-sm"
    :class="[
      selected ? 'list-item-selected text-highlighted' : 'text-default hover:bg-elevated/50',
      compact ? 'items-center py-1' : 'items-start py-1.5',
      nested ? '-ms-px w-[calc(100%+1px)] rounded-e-md' : 'w-full rounded-md',
    ]"
    :style="{ paddingInlineStart: `${8 + item.branchDepth * 10}px` }"
    :title="`#${item.pr.number} ${item.pr.title}`"
    :aria-current="selected ? 'true' : undefined"
    @click="select({ kind: 'pr', prKey: item.pr.key })"
  >
    <PrGlyph :tone="tone" :approved="item.progress?.approved" :title="reviewersTitle" :class="{ 'mt-0.5': !compact }" />

    <template v-if="compact">
      <span class="flex-1 truncate" :class="titleClass">{{ item.title.description }}</span>
      <PrSignals :item="item" class="text-xs" />
      <UnreadDot v-if="hasUnreadRun" />
      <CountBadge v-if="item.needsYou" :count="item.needsYou" />
    </template>

    <span v-else class="flex-1 min-w-0 space-y-0.5">
      <span class="flex items-center gap-1.5">
        <span class="flex-1 truncate" :class="titleClass">{{ item.title.description }}</span>
        <UnreadDot v-if="hasUnreadRun" />
        <CountBadge v-if="item.needsYou" :count="item.needsYou" />
      </span>
      <!-- Never grows: the label truncates rather than wrap, so every row is as tall. -->
      <span class="flex h-4 items-center gap-2 whitespace-nowrap text-xs text-muted">
        <!-- As on a stack's header, a scope that doesn't fit wraps out of sight. -->
        <span class="flex h-4 min-w-0 flex-1 flex-wrap gap-x-1 overflow-hidden">
          <span
            v-if="item.progress"
            class="min-w-0 truncate"
            :class="progressLabelClass(item.progress.tone)"
            :title="reviewersTitle"
          >
            {{ item.progress.label }}
          </span>

          <span v-if="scope">{{ scopeLabel }}</span>
        </span>
        <!-- Outside what wraps away, so where it's checked out stays in sight. -->
        <WorktreeTag :pr="item.pr" />
        <PrSignals :item="item" />
      </span>
    </span>
  </button>
</template>
