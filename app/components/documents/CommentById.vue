<script setup lang="ts">
import { NEW_COMMENT_ID } from '@core/documents/comments'

/** The card of a comment in the text, which may be the one being written. */
const props = defineProps<{ documentId: string; id: string }>()

const { commentsOf, draft, selectedId } = useDocumentComments()

const comment = computed(() => commentsOf(props.documentId).find(({ id }) => id === props.id))
</script>

<template>
  <DocumentsNewComment v-if="id === NEW_COMMENT_ID && draft" :draft="draft" />
  <DocumentsComment v-else-if="comment" :comment="comment" :selected="id === selectedId" />
</template>
