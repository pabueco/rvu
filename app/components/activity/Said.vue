<script setup lang="ts">
import { lineSpan } from '@core/domain/codeLocation'
import type { ConvEvent, ThreadRecord } from '@core/domain/types'
import { plural } from '@core/domain/words'
import type { ActivityComment } from '@core/views/activityLines'
import { THREAD_OUTCOME_BADGES } from '~/lib/badges'

// What someone said, in a quiet box under their line. A code comment, on its own line or in
// a review, starts with where it is and what came of it. A long one folds as a long code block does.
const props = defineProps<{ event: ConvEvent; comment?: ActivityComment }>()
defineEmits<{ open: [] }>()

/** Past this many lines it folds, to its first 5 (see the styles). */
const FOLD_AFTER_LINES = 8

/** What came of the comment's thread. Resolving says more than the code having moved on. */
function outcomeOf(thread: ThreadRecord) {
  if (thread.isResolved) return THREAD_OUTCOME_BADGES.resolved
  if (thread.isOutdated) return THREAD_OUTCOME_BADGES.outdated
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
/** The viewer's choice, which holds as the comment grows and shrinks with the window. */
const opened = ref(false)
const folded = computed(() => foldable.value && !opened.value)

const foldButton = computed(() =>
  folded.value
    ? { icon: 'i-lucide-chevrons-up-down', label: 'Expand comment' }
    : { icon: 'i-lucide-chevrons-down-up', label: 'Collapse comment' },
)

/** Measured again as images and fonts load and the window resizes. */
function measure() {
  const body = content.value?.firstElementChild
  if (!(body instanceof HTMLElement)) return

  foldable.value = body.scrollHeight > FOLD_AFTER_LINES * parseFloat(getComputedStyle(body).lineHeight)
}

// Folding shrinks the observed box, so measuring in the observer's own frame would loop.
let frame = 0
const sizes = new ResizeObserver(() => {
  cancelAnimationFrame(frame)
  frame = requestAnimationFrame(measure)
})
onMounted(() => {
  if (content.value) sizes.observe(content.value)
})
onBeforeUnmount(() => {
  sizes.disconnect()
  cancelAnimationFrame(frame)
})

/** A click anywhere on a folded comment opens it, but on a link, a button or code, which keep their own click. */
function openFolded(event: MouseEvent) {
  const target = event.target
  if (!folded.value || !(target instanceof Element) || target.closest('a, button, code')) return
  opened.value = true
}
</script>

<template>
  <div class="said group/said relative rounded-lg px-3 py-2">
    <!-- Its end leaves room for the fold button in the corner. -->
    <div v-if="header" class="mb-2 flex items-center gap-3 text-sm" :class="{ 'pe-7': foldable }">
      <ULink
        raw
        class="min-w-0 cursor-pointer rounded-sm font-mono text-xs text-muted decoration-[color:var(--ui-text-dimmed)] underline-offset-3 hover:underline focus-visible:outline-2 focus-visible:outline-primary/50"
        @click="$emit('open')"
      >
        <!-- In code's font, as the thread view and the Files tab show paths. -->
        <FilePath :path="header.path" :lines="header.lines" />
      </ULink>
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
        @click="opened = !opened"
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

/* As a folded code block in `markdown.css`: its first lines, fading into the box. The fade is
   whole by its last line, so a fold that lands between paragraphs still reads as cut off. */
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
  background: linear-gradient(to bottom, transparent, var(--said-bg) 70%);
  pointer-events: none;
}
</style>
