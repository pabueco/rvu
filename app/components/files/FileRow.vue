<script setup lang="ts">
import type { SeenState } from '@core/domain/fileSeen'
import type { FileChange } from '@core/domain/prFiles'
import type { PathCount } from '@core/views/diffComments'
import { nameOf } from '@core/views/fileTree'
import { badgeRow, type PlacedPr } from '@core/views/stackFiles'
import { plural } from '@core/domain/words'
import { AGENT_ICON } from '~/lib/badges'

const props = withDefaults(
  defineProps<{
    file: FileChange
    /** Null where seen doesn't apply, as in the difference. */
    seen: SeenState | null
    /** Its local content isn't GitHub's. */
    differs: boolean
    /** Its review threads the Comments filter shows, and whether one needs the viewer. */
    threads: PathCount | null
    /** The items agents reported in it, and how many need the viewer. */
    items: PathCount | null
    selected: boolean
    /** How far in it starts, in pixels. */
    indent: number
    /** On a stack page, the PRs that changed it, bottom first. */
    places?: PlacedPr[]
  }>(),
  { places: () => [] },
)
defineEmits<{ select: []; toggleSeen: [] }>()

const DIFFERS_TEXT = 'Differs between your local branch and GitHub'
const CHANGED_TEXT = 'Changed since you marked it seen'

const title = computed(() =>
  props.file.previousPath ? `${props.file.path}\nRenamed from ${props.file.previousPath}` : props.file.path,
)

const badges = computed(() => badgeRow(props.places))
const moreLabel = computed(() => plural(badges.value.more, 'more PR'))

const itemsBadge = computed(() => {
  if (!props.items) return null

  const { count, needsYou } = props.items
  const counted = plural(count, 'item')
  if (!needsYou) return { text: counted, color: 'text-muted' }
  return { text: `${counted}, ${plural(needsYou, 'needs', 'need')} you`, color: 'text-primary' }
})

const root = ref<HTMLElement>()
useScrollIntoView(root, () => props.selected)
</script>

<template>
  <!-- Two buttons side by side, since a button can't hold the seen toggle. -->
  <div
    ref="root"
    class="relative flex items-center gap-3 rounded-md pr-2 transition-colors"
    :class="selected ? 'list-item-selected' : 'hover:bg-elevated/50'"
    :style="{ paddingInlineStart: `${indent}px` }"
  >
    <button
      type="button"
      class="flex-1 min-w-0 flex items-center gap-2 py-1.5 text-left text-sm"
      :aria-current="selected ? 'true' : undefined"
      @click="$emit('select')"
    >
      <FilesFileIcon :status="file.status" :class="{ 'opacity-60': seen === 'seen' }" />
      <!-- The path goes on the name, as the status icons have tooltips of their own. -->
      <span class="flex-1 truncate" :class="seen === 'seen' ? 'text-muted' : 'font-medium text-default'" :title="title">
        {{ nameOf(file.path) }}
      </span>
      <span v-if="places.length" class="flex shrink-0 items-center gap-1">
        <StackPlace v-for="{ place, pr } in badges.shown" :key="pr.key" :place="place" :pr="pr" />
        <span v-if="badges.more" class="text-xs text-dimmed tabular-nums" :aria-label="moreLabel">
          +{{ badges.more }}
        </span>
      </span>
      <AppTooltip v-if="differs" :text="DIFFERS_TEXT">
        <UIcon name="i-lucide-git-compare" class="size-3 shrink-0 text-muted" :aria-label="DIFFERS_TEXT" />
      </AppTooltip>
      <AppTooltip v-if="seen === 'changed'" :text="CHANGED_TEXT">
        <UIcon name="i-lucide-history" class="size-3 shrink-0 text-warning" :aria-label="CHANGED_TEXT" />
      </AppTooltip>
      <!-- As in the sidebar: every thread, then the blue count of those that need the viewer. -->
      <template v-if="threads">
        <span
          class="flex shrink-0 items-center gap-0.5 text-muted tabular-nums"
          :aria-label="plural(threads.count, 'thread')"
        >
          <UIcon name="i-lucide-message-square" class="size-3.5" />
          {{ threads.count }}
        </span>
        <CountBadge v-if="threads.needsYou" :count="threads.needsYou" :aria-label="`${threads.needsYou} need you`" />
      </template>
      <AppTooltip v-if="itemsBadge" :text="itemsBadge.text">
        <UIcon
          :name="AGENT_ICON"
          class="size-3.5 shrink-0"
          :class="itemsBadge.color"
          role="img"
          :aria-label="itemsBadge.text"
        />
      </AppTooltip>
      <PrStats
        :stats="{ additions: file.additions, deletions: file.deletions, changedFiles: 1 }"
        hide-files
        class="shrink-0"
        :class="{ 'opacity-60': seen === 'seen' }"
      />
    </button>

    <!-- Stays a plain button: a UButton's padding and icon size push the line stats left by 6px. -->
    <button
      v-if="seen"
      type="button"
      class="shrink-0 flex rounded p-0.5 transition-colors hover:bg-elevated"
      :class="seen === 'seen' ? 'text-success' : 'text-dimmed hover:text-highlighted'"
      :aria-label="seen === 'seen' ? 'Seen. Mark it not seen' : 'Mark seen'"
      :aria-pressed="seen === 'seen'"
      @click="$emit('toggleSeen')"
    >
      <UIcon :name="seen === 'seen' ? 'i-lucide-circle-check' : 'i-lucide-circle'" class="size-3.5" />
    </button>
  </div>
</template>
