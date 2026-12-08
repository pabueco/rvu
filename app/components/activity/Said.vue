<script setup lang="ts">
import { lineSpan } from '@core/domain/codeLocation'
import type { ConvEvent, ThreadRecord } from '@core/domain/types'
import { plural } from '@core/domain/words'
import type { ActivityComment } from '@core/views/activity'

// What someone said, in a quiet box under their line. A review's comment starts with where
// it is and what came of it. A long one folds as a long code block does.
const props = defineProps<{ event: ConvEvent; comment?: ActivityComment }>()
defineEmits<{ open: [] }>()

/** Past this many lines it folds, to its first 5 (see the styles). */
const FOLD_AFTER_LINES = 8

/** What came of the comment's thread. Resolving says more than the code having moved on. */
function outcomeOf(thread: ThreadRecord) {
  if (thread.isResolved) return { icon: 'i-lucide-check', label: 'Resolved' }
  if (thread.isOutdated) return { icon: 'i-lucide-history', label: 'Outdated' }
  return null
}

const header = computed(() => {
  const thread = props.comment?.thread
  if (!props.comment || thread?.kind !== 'code' || !thread.path) return null

  const { replies } = props.comment
  return {
    path: thread.path,
    lines: lineSpan(thread.lineRange),
    replies: replies ? plural(replies, 'reply', 'replies') : null,
    outcome: outcomeOf(thread),
  }
})

const content = ref<HTMLElement | null>(null)
const foldable = ref(false)
const folded = ref(false)

const foldButton = computed(() =>
  folded.value
    ? { icon: 'i-lucide-chevrons-up-down', label: 'Expand comment' }
    : { icon: 'i-lucide-chevrons-down-up', label: 'Collapse comment' },
)

/** Folds the first time it's found long, as images and fonts load. After that, it's the viewer's to fold. */
function measure() {
  const body = content.value?.firstElementChild
  if (!(body instanceof HTMLElement)) return

  const tall = body.scrollHeight > FOLD_AFTER_LINES * parseFloat(getComputedStyle(body).lineHeight)
  if (tall && !foldable.value) folded.value = true
  foldable.value = tall
}

const sizes = new ResizeObserver(measure)
onMounted(() => {
  if (content.value) sizes.observe(content.value)
})
onBeforeUnmount(() => sizes.disconnect())

/** A click anywhere on a folded comment opens it, but on a link, which keeps its own click. */
function openFolded(event: MouseEvent) {
  if (folded.value && !(event.target as Element).closest('a')) folded.value = false
}
</script>

<template>
  <div class="said group/said relative rounded-lg px-3 py-2">
    <div v-if="header" class="mb-1 flex items-center gap-3 text-xs">
      <button
        type="button"
        class="min-w-0 cursor-pointer rounded-sm text-muted decoration-dimmed underline-offset-3 hover:underline focus-visible:outline-2 focus-visible:outline-primary/50"
        @click="$emit('open')"
      >
        <FilePath :path="header.path" :lines="header.lines" />
      </button>
      <span class="ms-auto flex shrink-0 items-center gap-1.5 text-dimmed">
        <span v-if="header.replies" class="flex items-center gap-1">
          <UIcon name="i-lucide-reply" class="size-3.5" />
          {{ header.replies }}
        </span>
        <span v-if="header.replies && header.outcome">·</span>
        <span v-if="header.outcome" class="flex items-center gap-1">
          <UIcon :name="header.outcome.icon" class="size-3.5" />
          {{ header.outcome.label }}
        </span>
      </span>
    </div>

    <div ref="content" class="content" :class="{ folded }" @click="openFolded">
      <MarkdownBody :html="event.bodyHtml ?? ''" variant="comment" />
    </div>
    <DetailMessageReactions :event="event" />

    <AppTooltip v-if="foldable" :text="foldButton.label">
      <UButton
        :icon="foldButton.icon"
        :aria-label="foldButton.label"
        :aria-expanded="!folded"
        variant="ghost"
        color="neutral"
        class="absolute top-1 right-1 opacity-0 group-hover/said:opacity-100 focus-visible:opacity-100"
        @click="folded = !folded"
      />
    </AppTooltip>
  </div>
</template>

<style scoped>
/* Solid, so a folded comment can fade into it. */
.said {
  --said-bg: color-mix(in oklab, var(--ui-bg-elevated) 50%, var(--ui-bg));
  background-color: var(--said-bg);
}

/* As a folded code block in `markdown.css`: its first lines, fading into the box. */
.folded {
  position: relative;
  cursor: pointer;
}
.folded > :deep(.markdown-body) {
  max-height: 5lh;
  overflow: hidden;
}
.folded::after {
  content: '';
  position: absolute;
  inset: auto 0 0;
  height: 3lh;
  background: linear-gradient(to bottom, transparent, var(--said-bg));
  pointer-events: none;
}
</style>
