<script setup lang="ts">
import { NEW_COMMENT_ID } from '@core/documents/comments'

/** The card of a comment in the text, which may be the one being written. */
const props = defineProps<{ documentId: string; id: string }>()

const { commentsOf, selectedId } = useDocumentComments()
const { draftOf } = useCommentWriting()

const draft = computed(() => (props.id === NEW_COMMENT_ID ? draftOf(props.documentId) : null))
const comment = computed(() => commentsOf(props.documentId).find(({ id }) => id === props.id))
</script>

<template>
  <DocumentsNewComment v-if="draft" :draft="draft" />
  <DocumentsComment v-else-if="comment" :comment="comment" :selected="id === selectedId" />
</template>
