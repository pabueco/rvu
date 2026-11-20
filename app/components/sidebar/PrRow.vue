<script setup lang="ts">
import { describeReviewers } from '@core/domain/reviewers'
import type { SidebarPr } from '@core/views/sidebar'
import { PROGRESS_LABEL_CLASSES } from '~/progressStyles'

const props = defineProps<{ item: SidebarPr, nested?: boolean }>()
const { selection, select, prListDensity } = useWorkspace()
const { unread } = useActionRuns()
const hasUnreadRun = computed(() => unread.value.prs.has(props.item.pr.key))
const selected = computed(() =>
  selection.value.kind === 'pr' && selection.value.prKey === props.item.pr.key)
const compact = computed(() => prListDensity.value === 'compact')
const tone = computed(() => props.item.progress?.tone ?? null)

// A stack's header names its scopes, so only a PR on its own shows one.
const scope = computed(() => props.nested ? null : props.item.title.scope)

const reviewersTitle = computed(() => describeReviewers(props.item.progress?.people ?? []) || undefined)
</script>

<template>
  <button
    type="button"
    class="relative w-full flex gap-2 rounded-md px-2 text-left text-[13px] leading-[18px]"
    :class="[
      selected ? 'list-item-selected text-highlighted' : 'text-default hover:bg-elevated/50',
      compact ? 'items-center py-1' : 'items-start py-1.5',
    ]"
    :style="{ marginLeft: `${item.branchDepth * 10}px`, width: `calc(100% - ${item.branchDepth * 10}px)` }"
    :title="`#${item.pr.number} ${item.pr.title}`"
    :aria-current="selected ? 'true' : undefined"
    @click="select({ kind: 'pr', prKey: item.pr.key })"
  >
    <SidebarPrGlyph :tone="tone" :title="reviewersTitle" :class="{ 'mt-0.5': !compact }" />

    <template v-if="compact">
      <span class="flex-1 truncate" :class="{ 'first-letter:uppercase': item.title.type, 'text-muted': item.pr.isDraft }">{{ item.title.description }}</span>
      <SidebarPrSignals :item="item" class="text-xs" />
      <UnreadDot v-if="hasUnreadRun" />
      <SidebarCountBadge v-if="item.needsYou" :count="item.needsYou" />
    </template>

    <span v-else class="flex-1 min-w-0 space-y-0.5">
      <span class="flex items-center gap-1.5">
        <span class="flex-1 truncate" :class="{ 'first-letter:uppercase': item.title.type, 'text-muted': item.pr.isDraft }">{{ item.title.description }}</span>
        <UnreadDot v-if="hasUnreadRun" />
        <SidebarCountBadge v-if="item.needsYou" :count="item.needsYou" />
      </span>
      <!-- Never grows: the label truncates rather than wrap, so every row is as tall. -->
      <span class="flex h-4 items-center gap-2 whitespace-nowrap text-xs text-muted">
        <!-- As on a stack's header, a scope that doesn't fit wraps out of sight. -->
        <span class="flex h-4 min-w-0 flex-1 flex-wrap gap-x-1 overflow-hidden">
          <span
            v-if="item.progress"
            class="min-w-0 truncate"
            :class="PROGRESS_LABEL_CLASSES[item.progress.tone]"
            :title="reviewersTitle"
          >{{ item.progress.label }}</span>
          <!-- The dot rides with the scope, so it wraps out of sight along with it. -->
          <span v-if="scope">{{ item.progress ? '· ' : '' }}{{ scope }}</span>
        </span>
        <SidebarPrSignals :item="item" />
      </span>
    </span>
  </button>
</template>
