<script setup lang="ts">
import type { ThreadView } from '@core/domain/threadView'
import type { Actor } from '@core/domain/types'
import { editKey, newDescriptionTarget } from '@core/drafts/drafts'
import { descriptionEditRequest, takeDescriptionEditRequest } from '~/composables/usePrCommands'

/**
 * Writes the description of a PR that has none, at the top of its main conversation, where the
 * description shows once it's saved. It's there while asked for, or while a draft of it is kept.
 */
const props = defineProps<{ view: ThreadView }>()

const { snapshots, viewer } = useWorkspace()
const { drafts } = useDrafts()

const target = computed(() => newDescriptionTarget(props.view.pr))
const hasDescription = computed(
  () => snapshots.value.get(props.view.pr.key)?.events.some(e => e.kind === 'description') ?? false,
)
const hasDraft = computed(() => drafts.value.has(editKey(props.view.pr.key, target.value.messageId)))

const writing = ref(false)
const shown = computed(() => !hasDescription.value && (writing.value || hasDraft.value))
const editor = ref<{ focusEnd(): void } | null>(null)

const author = computed<Actor | null>(() => (viewer.value ? { login: viewer.value.login, kind: 'user' } : null))

watch(
  descriptionEditRequest,
  async () => {
    if (hasDescription.value || !takeDescriptionEditRequest(props.view.pr.key)) return
    writing.value = true
    await nextTick()
    editor.value?.focusEnd()
  },
  { immediate: true },
)
</script>

<template>
  <article v-if="shown" class="new-description">
    <header class="mb-4 flex h-6 items-center gap-1.5 text-sm whitespace-nowrap">
      <DetailMessageAvatar :actor="author" size="card" />
      <span class="min-w-0 truncate font-semibold text-highlighted">{{ author?.login }}</span>
      <span class="min-w-0 truncate text-muted">writing a description</span>
    </header>
    <DetailMessageEditor ref="editor" :target="target" :view="view" @close="writing = false" />
  </article>
</template>

<style scoped>
/* An open message's card, which is what this becomes once it's saved. */
.new-description {
  padding: 0.625rem 0.875rem 0.875rem;
  border: 1px solid color-mix(in oklab, var(--ui-border-accented) 70%, transparent);
  border-radius: 0.5rem;
  background-color: color-mix(in oklab, var(--ui-bg-elevated) 40%, var(--ui-bg));
}
</style>
