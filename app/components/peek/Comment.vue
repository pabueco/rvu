<script setup lang="ts">
import { lineSpan } from '@core/domain/codeLocation'
import { agoText } from '@core/domain/preview'
import { prState } from '@core/domain/prStatus'
import { shownDescription } from '@core/domain/prTitle'
import { messagesAfter } from '@core/domain/threadState'
import type { ConvEvent, PullSnapshot } from '@core/domain/types'
import { plural } from '@core/domain/words'
import { openPr, openThreadAt } from '~/composables/workspace/navigation'
import { policy } from '~/composables/workspace/views'
import { PR_STATE_BADGES, threadOutcomeBadge } from '~/lib/badges'

const props = defineProps<{ snapshot: PullSnapshot; comment: ConvEvent }>()
const emit = defineEmits<{ opened: [] }>()

const { snapshots, titleParser } = useWorkspace()
const now = useNow(60_000)

const pr = computed(() => props.snapshot.pr)
const stateBadge = computed(() => PR_STATE_BADGES[prState(pr.value)])

/** The code thread it's in. The conversation is one long thread, whose replies and outcome say nothing. */
const codeThread = computed(() => {
  const thread = props.snapshot.threads.find(t => t.key === props.comment.threadKey)
  return thread?.kind === 'code' ? thread : null
})
const replies = computed(() => {
  if (!codeThread.value) return null
  const count = messagesAfter(props.comment, props.snapshot, codeThread.value, policy.value).length
  return count ? plural(count, 'reply', 'replies') : null
})
const outcome = computed(() => codeThread.value && threadOutcomeBadge(codeThread.value))
const openLabel = computed(() => (snapshots.value.has(pr.value.key) ? 'Open in rvu' : null))

function open() {
  const { threadKey, id } = props.comment
  if (threadKey) openThreadAt(pr.value.key, threadKey, id)
  else openPr(pr.value.key)
  emit('opened')
}
</script>

<template>
  <div class="flex items-center gap-2 border-b border-default px-4 py-2">
    <UIcon :name="stateBadge.icon" class="size-4 shrink-0" :class="stateBadge.text" />
    <span class="min-w-0 flex-1 truncate">{{ shownDescription(titleParser(pr.title)) }}</span>
    <span class="shrink-0 text-xs text-muted">#{{ pr.number }}</span>
  </div>

  <div class="max-h-72 space-y-2 overflow-y-auto p-4">
    <div class="flex items-center gap-2 text-xs text-muted">
      <DetailMessageAvatar :actor="comment.actor" size="card" />
      <span class="shrink-0 text-sm font-medium text-highlighted">{{ comment.actor?.login ?? 'ghost' }}</span>
      <span class="shrink-0">{{ agoText(comment.at, now) }}</span>
      <FilePath
        v-if="codeThread?.path"
        :path="codeThread.path"
        :lines="lineSpan(codeThread.lineRange)"
        class="ms-auto font-mono"
      />
    </div>
    <MarkdownBody :html="comment.bodyHtml ?? ''" variant="comment" />
  </div>

  <PeekFooter v-if="replies || outcome || openLabel" :open-label="openLabel" @open="open">
    <span v-if="replies">{{ replies }}</span>
    <span v-if="replies && outcome">·</span>
    <span v-if="outcome" class="flex items-center gap-1">
      <UIcon :name="outcome.icon" class="size-3.5" />
      {{ outcome.label }}
    </span>
  </PeekFooter>
</template>
