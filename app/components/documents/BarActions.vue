<script setup lang="ts">
import { plural } from '@core/domain/words'
import { AGENT_ICON } from '~/lib/badges'

/** What a document's bar offers, beside the list and in full view: its comments, how it reads, and the copy for an agent. */
const props = defineProps<{ documentId: string }>()

const { contentOf } = useDocuments()
const { commentsOf, unsentCount, copyForAgent } = useDocumentComments()

const openCount = computed(
  () => commentsOf(props.documentId).filter(comment => comment.status.kind !== 'resolved').length,
)

/** Why there's nothing to copy, or null when there is. */
const blocked = computed(() => {
  if (unsentCount(props.documentId) === 0) return 'No unsent comments to copy'
  return contentOf(props.documentId).state === 'ready' ? null : 'The document isn’t there to quote from'
})
</script>

<template>
  <span v-if="openCount > 0" class="shrink-0 text-sm text-muted">{{ plural(openCount, 'comment') }}</span>
  <DocumentsReadingPopover />
  <AppTooltip
    :text="blocked ?? 'Copy the unsent comments for an agent'"
    :shortcut="blocked ? undefined : 'copyForAgent'"
  >
    <!-- The tooltip goes on this, because a disabled button gets no pointer events. -->
    <span class="shrink-0">
      <UButton
        :icon="AGENT_ICON"
        label="Copy for agent"
        :disabled="blocked !== null"
        @click="copyForAgent(documentId)"
      />
    </span>
  </AppTooltip>
</template>
