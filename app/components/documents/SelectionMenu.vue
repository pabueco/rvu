<script setup lang="ts">
import { previewOf } from '@core/domain/preview'
import type { PickedWords } from '~/platform/documentSelection'

/** What can be done with the words just picked, right below them. */
const props = defineProps<{ documentId: string; picked: PickedWords }>()
const emit = defineEmits<{ close: [] }>()

const { commentsOf, start, addPlace } = useDocumentComments()
const { isWriting } = useCommentWriting()
const { documentMarksHidden } = usePreferences()

/** The text stays what's being worked with: it keeps the focus, and so the selection, and the app's shortcuts stay on. */
const content = computed(() => ({
  align: 'end' as const,
  // Below a short last line, it starts with the text instead of sticking out.
  collisionBoundary: props.picked.range.startContainer.parentElement?.closest('article'),
  collisionPadding: 0,
  'data-keeps-shortcuts': '',
  onOpenAutoFocus: (event: Event) => event.preventDefault(),
}))

/** The last line of the words. A triple click also takes in the start of the next paragraph, which has no width. */
const reference = computed(() => {
  const { range } = props.picked
  return {
    getBoundingClientRect: () =>
      [...range.getClientRects()].findLast(rect => rect.width > 0) ?? range.getBoundingClientRect(),
    contextElement: range.startContainer.parentElement ?? undefined,
  }
})

/** While comments are hidden, Comment brings back the one being written instead. */
const blocked = computed(() => isWriting(props.documentId) && !documentMarksHidden.value)

function comment() {
  start(props.documentId, props.picked.source)
  emit('close')
}

const others = computed(() =>
  commentsOf(props.documentId)
    .toSorted((a, b) => b.createdAt.localeCompare(a.createdAt))
    .map(({ id, body }) => ({
      label: previewOf(body, 80),
      icon: 'i-lucide-message-square',
      onSelect: () => {
        void addPlace(id, props.picked.source)
        emit('close')
      },
    })),
)
const addToItems = computed(() => [[{ type: 'label' as const, label: 'Add the selection to' }], others.value])
</script>

<template>
  <UPopover
    open
    :reference="reference"
    :content="content"
    :ui="{ content: 'flex gap-1 p-1' }"
    @update:open="emit('close')"
  >
    <template #content>
      <AppTooltip :text="blocked ? 'Add or discard the comment you’re writing first' : undefined">
        <!-- The tooltip goes on this, because a disabled button gets no pointer events. -->
        <span>
          <UButton
            icon="i-lucide-message-square-plus"
            label="Comment"
            variant="ghost"
            color="neutral"
            :disabled="blocked"
            @click="comment"
          />
        </span>
      </AppTooltip>
      <UDropdownMenu
        v-if="others.length > 0"
        :items="addToItems"
        :content="{ align: 'start' }"
        :ui="{ content: 'max-w-80' }"
      >
        <UButton label="Add to…" trailing-icon="i-lucide-chevron-down" variant="soft" color="neutral" />
      </UDropdownMenu>
    </template>
  </UPopover>
</template>
