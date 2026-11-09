<script setup lang="ts">
import { hasUploadPlaceholder, UPLOAD_PENDING_MESSAGE } from '@core/compose/attachments'
import { shortAgo } from '@core/domain/preview'
import { REACTIONS, reactorsLabel } from '@core/domain/reactions'
import { inlineCommentsLabel } from '@core/domain/threadTimeline'
import type { ThreadView } from '@core/domain/threadView'
import type { ConvEvent, ReactorLists } from '@core/domain/types'

const props = defineProps<{ event: ConvEvent, view: ThreadView, counted: boolean, now: number }>()
const { react, edit, reactorsOf } = useMessageActions()
const { openedAt, currentLinkComments } = useWorkspace()

/** The group of PR links this comment feeds, such as "Storybook". */
const linkGroup = computed(() => currentLinkComments.value.get(props.event.id))

// Tool and bot output starts folded, because it isn't part of the conversation.
// A pending reply doesn't count yet either, but it's the viewer's own words.
const folds = computed(() => !props.counted && !props.event.pending)
const open = ref(!folds.value)
watch(folds, (folded) => { open.value = !folded })
// Unless it's what was asked for, such as the comment behind a PR link.
watch(openedAt, ({ messageId }) => { if (messageId === props.event.id) open.value = true }, { immediate: true })

const absolute = computed(() => new Date(props.event.at).toLocaleString())

const chips = computed(() => (props.event.reactions ?? []).map(reaction => ({
  ...reaction,
  ...REACTIONS.find(r => r.content === reaction.content)!,
})))

const reactors = shallowRef<ReactorLists | null>(null)
const reactorsFailed = ref(false)
let latestReactors = 0

async function loadReactors() {
  const request = ++latestReactors
  reactorsFailed.value = false
  const lists = await reactorsOf(props.event)
  if (request !== latestReactors) return
  reactors.value = lists ?? reactors.value
  reactorsFailed.value = !lists
}

// Only once someone has looked. A pill being hovered would otherwise show the old names.
watch(() => props.event.reactions, () => {
  if (reactors.value) void loadReactors()
})

function reactorsText(chip: typeof chips.value[number]) {
  if (!reactors.value) return reactorsFailed.value ? chip.label : 'Loading…'
  return reactorsLabel(reactors.value[chip.content] ?? [], chip.count) ?? chip.label
}

const editing = ref(false)
const saving = ref(false)
const editText = ref('')
const editor = ref<{ focusEnd(): void } | null>(null)
const uploading = computed(() => hasUploadPlaceholder(editText.value))

async function startEdit() {
  editText.value = props.event.body ?? ''
  open.value = true
  editing.value = true
  await nextTick()
  editor.value?.focusEnd()
}

async function saveEdit() {
  const body = editText.value
  if (!body.trim() || saving.value || uploading.value) return
  if (body === props.event.body) {
    editing.value = false
    return
  }
  saving.value = true
  // A failure keeps the editor open, so what was typed isn't lost.
  if (await edit(props.event, body)) editing.value = false
  saving.value = false
}
</script>

<template>
  <article class="group/message space-y-1" :class="{ 'opacity-70': !counted }">
    <header class="flex items-center gap-1.5 text-xs">
      <span class="font-semibold text-highlighted select-text">
        @{{ event.actor?.login ?? 'ghost' }}
      </span>
      <span v-if="event.actor?.kind === 'bot'" class="rounded border border-default px-1 text-[10px] text-muted">bot</span>
      <span v-if="linkGroup" class="flex items-center gap-1 text-muted" :title="`Shown as ${linkGroup} above the threads`">
        <UIcon name="i-lucide-link" class="size-3" />{{ linkGroup }}
      </span>
      <span v-if="event.kind === 'description'" class="text-muted">opened this PR</span>
      <ReviewBadge v-if="event.reviewState" :state="event.reviewState" />
      <AppTooltip v-if="event.pending" text="In your review. Nobody sees it until you submit the review.">
        <UBadge label="Pending" size="sm" variant="subtle" color="primary" />
      </AppTooltip>
      <time :datetime="event.at" :title="absolute" class="text-dimmed">{{ shortAgo(event.at, now) }}</time>
      <span v-if="event.editedAt" class="text-dimmed" :title="`Edited ${new Date(event.editedAt).toLocaleString()}`">edited</span>
      <button
        v-if="folds"
        type="button"
        class="text-muted hover:text-default underline"
        :aria-expanded="open"
        @click="open = !open"
      >
        {{ open ? 'Hide' : 'Show' }}
      </button>
      <DetailMessageActions v-if="!editing" :event="event" :view="view" @edit="startEdit" />
    </header>
    <div v-if="editing" class="space-y-2">
      <EditorReplyEditor
        ref="editor"
        v-model="editText"
        :view="view"
        placeholder="Write something… Use @ to mention someone."
        @submit="saveEdit"
      />
      <p v-if="uploading" class="text-xs text-muted" role="status">
        {{ UPLOAD_PENDING_MESSAGE }}
      </p>
      <div class="flex justify-end gap-2">
        <UButton label="Cancel" size="sm" variant="ghost" color="neutral" :disabled="saving" @click="editing = false" />
        <AppTooltip shortcut="send" text="Save">
          <UButton label="Save" size="sm" :loading="saving" :disabled="!editText.trim() || uploading" @click="saveEdit" />
        </AppTooltip>
      </div>
    </div>
    <template v-else>
      <MarkdownBody v-if="open && event.bodyHtml" :html="event.bodyHtml" />
      <p v-else-if="event.reviewState && !event.bodyHtml && !event.inlineCommentCount" class="text-sm text-muted">
        No comment.
      </p>
      <p v-if="open && event.inlineCommentCount" class="text-xs text-muted">
        {{ inlineCommentsLabel(event.inlineCommentCount) }}
      </p>
      <div v-if="open && chips.length" class="flex flex-wrap gap-1 pt-2">
        <AppTooltip v-for="chip in chips" :key="chip.content" :text="reactorsText(chip)">
          <!-- The tooltip goes on this, because a disabled button gets no pointer events. -->
          <span class="inline-flex" @pointerenter="loadReactors" @focusin="loadReactors">
            <button
              type="button"
              class="inline-flex h-6 items-center gap-1 rounded-full border px-2 text-xs tabular-nums transition-colors enabled:hover:bg-elevated disabled:pointer-events-none"
              :class="chip.viewerReacted ? 'border-primary/60 bg-primary/10 text-highlighted' : 'border-default text-muted'"
              :aria-label="`${chip.label}: ${chip.count}`"
              :aria-pressed="chip.viewerReacted"
              :disabled="!event.remote?.can.react"
              @click="react(event, chip.content)"
            >
              <span aria-hidden="true">{{ chip.emoji }}</span>
              <span>{{ chip.count }}</span>
            </button>
          </span>
        </AppTooltip>
      </div>
    </template>
  </article>
</template>
