<script setup lang="ts">
import { shortAgo } from '@core/domain/preview'
import type { ConvEvent } from '@core/domain/types'
import { sanitizeHtml } from '~/platform/sanitize'

const props = defineProps<{ event: ConvEvent, counted: boolean, now: number }>()

const REVIEW_LABELS: Record<string, string> = {
  APPROVED: 'approved',
  CHANGES_REQUESTED: 'requested changes',
  COMMENTED: 'reviewed',
  DISMISSED: 'review dismissed',
}

// Tool and bot output starts folded, because it isn't part of the conversation.
const open = ref(props.counted)
watch(() => props.counted, (counted) => { open.value = counted })

const html = computed(() => sanitizeHtml(props.event.bodyHtml ?? ''))
const label = computed(() => {
  if (props.event.kind === 'description') return 'opened this PR'
  return props.event.reviewState ? REVIEW_LABELS[props.event.reviewState] ?? 'reviewed' : ''
})
const absolute = computed(() => new Date(props.event.at).toLocaleString())
</script>

<template>
  <article class="space-y-1" :class="{ 'opacity-70': !counted }">
    <header class="flex items-baseline gap-1.5 text-xs">
      <span class="font-semibold text-highlighted select-text">
        @{{ event.actor?.login ?? 'ghost' }}
      </span>
      <span v-if="event.actor?.kind === 'bot'" class="rounded border border-default px-1 text-[10px] text-muted">bot</span>
      <span v-if="label" class="text-muted">{{ label }}</span>
      <time :datetime="event.at" :title="absolute" class="text-dimmed">{{ shortAgo(event.at, now) }}</time>
      <button
        v-if="!counted"
        type="button"
        class="text-muted hover:text-default underline"
        :aria-expanded="open"
        @click="open = !open"
      >
        {{ open ? 'Hide' : 'Show' }}
      </button>
    </header>
    <!-- eslint-disable-next-line vue/no-v-html -- sanitized above -->
    <div v-if="open && html" class="markdown-body select-text" v-html="html" />
  </article>
</template>
