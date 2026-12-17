<script setup lang="ts">
import type { Item } from '@core/agents/reports'

/** What the user says to an item, under its Ask box: comment on the PR, agree, done or dismiss, and a note. */
defineProps<{ item: Item }>()
</script>

<template>
  <div class="mt-3 space-y-2.5">
    <div class="flex flex-wrap items-center gap-2">
      <AgentCommentButton :item="item" shortcut="reply" />
      <AgentAnswerButtons :item="item" />
    </div>
    <AgentNoteField v-if="item.answer" :item="item" />
  </div>
</template>
