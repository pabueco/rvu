<script setup lang="ts">
import { hasUploadPlaceholder, UPLOAD_PENDING_MESSAGE } from '@core/compose/attachments'
import { previewOf, shortAgo } from '@core/domain/preview'
import { REACTIONS, reactorsLabel } from '@core/domain/reactions'
import { editorContextOf } from '@core/compose/editing'
import { inlineCommentsLabel } from '@core/domain/threadTimeline'
import type { ThreadView } from '@core/domain/threadView'
import type { ConvEvent, ReactorLists } from '@core/domain/types'

/**
 * `clamped` cuts a long text short until asked for the rest, as the description is in the main thread.
 * `card` draws an open message as a card, as the Conversation tab does. A Files tab thread is a card
 * already, so its messages aren't.
 */
const props = defineProps<{
  event: ConvEvent
  view: ThreadView
  counted: boolean
  now: number
  clamped?: boolean
  card?: boolean
}>()
const { react, edit, reactorsOf } = useMessageActions()
const { openedAt, currentLinkComments } = useWorkspace()

/** The group of PR links this comment feeds, such as "Storybook". */
const linkGroup = computed(() => currentLinkComments.value.get(props.event.id))

// Any message folds to one line. Tool and bot output starts folded, because it isn't part
// of the conversation. A pending reply doesn't count yet either, but it's the viewer's own words.
const startsFolded = computed(() => !props.counted && !props.event.pending)
const open = ref(!startsFolded.value)
watch(startsFolded, folded => {
  open.value = !folded
})
// Unless it's what was asked for, such as the comment behind a PR link.
watch(
  openedAt,
  ({ messageId }) => {
    if (messageId === props.event.id) open.value = true
  },
  { immediate: true },
)

const author = computed(() => props.event.actor?.login ?? 'ghost')
const isBot = computed(() => props.event.actor?.kind === 'bot')
const preview = computed(
  () =>
    previewOf(props.event.body) ||
    (props.event.inlineCommentCount ? inlineCommentsLabel(props.event.inlineCommentCount) : ''),
)

const clampBox = ref<HTMLElement | null>(null)
const showsAll = ref(false)
const overflows = ref(false)
// Images load late, so this watches the text grow as well as the box.
const clampSize = new ResizeObserver(() => {
  const box = clampBox.value
  overflows.value = Boolean(box && box.scrollHeight > box.clientHeight + 1)
})
// The clamp can switch on for the same box: going from the description's own thread to the
// main thread keeps this message, as both show the same event.
watch(
  [clampBox, () => props.clamped],
  ([box, clamped]) => {
    clampSize.disconnect()
    if (box && clamped) [box, ...box.children].forEach(el => clampSize.observe(el))
  },
  { flush: 'post' },
)
onUnmounted(() => clampSize.disconnect())
const clamps = computed(() => props.clamped && !showsAll.value)

const absolute = computed(() => new Date(props.event.at).toLocaleString())

// A folded row among cards is inset so its avatar sits on the line, which runs through the cards' avatars.
const layout = computed(() => {
  if (props.card && open.value) return 'message-card'
  if (props.card) return 'grid grid-cols-[1.25rem_minmax(0,1fr)] gap-x-1.5 ps-(--card-inset)'
  return 'grid grid-cols-[1.5rem_minmax(0,1fr)] gap-x-2.5'
})

const chips = computed(() =>
  (props.event.reactions ?? []).map(reaction => ({
    ...reaction,
    ...REACTIONS.find(r => r.content === reaction.content)!,
  })),
)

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
watch(
  () => props.event.reactions,
  () => {
    if (reactors.value) void loadReactors()
  },
)

function reactorsText(chip: (typeof chips.value)[number]) {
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
  <article
    class="group/message"
    :class="layout"
    :data-collapsed="open ? undefined : ''"
    :data-pending="event.pending ? '' : undefined"
  >
    <button
      v-if="!open"
      type="button"
      class="col-span-2 grid h-7 min-w-0 grid-cols-subgrid items-center rounded-md text-left transition-colors hover:bg-elevated/50"
      :aria-expanded="false"
      @click="open = true"
    >
      <DetailMessageAvatar :actor="event.actor" size="small" class="justify-self-center" />
      <span class="flex min-w-0 items-center gap-1.5 pe-1.5 text-sm whitespace-nowrap">
        <span class="font-medium text-toned">{{ author }}</span>
        <span v-if="isBot" class="rounded bg-elevated px-1 text-xs text-muted">bot</span>
        <ReviewBadge v-if="event.reviewState" :state="event.reviewState" />
        <span class="min-w-0 flex-1 truncate text-muted">{{ preview }}</span>
        <time :datetime="event.at" :title="absolute" class="text-xs text-muted">{{ shortAgo(event.at, now) }}</time>
        <UIcon name="i-lucide-chevron-right" class="size-3 shrink-0 text-dimmed" />
      </span>
    </button>

    <template v-else>
      <DetailMessageAvatar v-if="!card" :actor="event.actor" />
      <div class="min-w-0">
        <header class="flex h-6 items-center gap-1.5 text-sm whitespace-nowrap">
          <DetailMessageAvatar v-if="card" :actor="event.actor" size="card" />
          <span class="min-w-0 truncate font-semibold text-highlighted select-text">{{ author }}</span>
          <span v-if="isBot" class="shrink-0 rounded bg-elevated px-1 text-xs text-muted">bot</span>
          <span
            v-if="linkGroup"
            class="flex min-w-0 items-center gap-1 text-muted"
            :title="`Shown as ${linkGroup} above the threads`"
          >
            <UIcon name="i-lucide-link" class="size-3" />{{ linkGroup }}
          </span>
          <span v-if="event.kind === 'description'" class="min-w-0 truncate text-muted">opened this PR</span>
          <ReviewBadge v-if="event.reviewState" :state="event.reviewState" />
          <AppTooltip v-if="event.pending" text="In your review. Nobody sees it until you submit the review.">
            <UBadge label="Pending" variant="soft" color="primary" />
          </AppTooltip>
          <span class="min-w-0 truncate text-xs text-muted">
            <time :datetime="event.at" :title="absolute">{{ shortAgo(event.at, now) }}</time>
            <span v-if="event.editedAt" :title="`Edited ${new Date(event.editedAt).toLocaleString()}`"> · edited</span>
          </span>
          <AppTooltip text="Collapse">
            <UButton
              icon="i-lucide-chevron-up"
              size="xs"
              variant="ghost"
              color="neutral"
              aria-label="Collapse"
              :aria-expanded="true"
              class="-my-1 opacity-0 transition-opacity group-hover/message:opacity-100 focus-visible:opacity-100"
              @click="open = false"
            />
          </AppTooltip>
          <DetailMessageActions v-if="!editing" :event="event" :view="view" @edit="startEdit" />
        </header>
        <div v-if="editing" class="mt-1 space-y-2">
          <EditorReplyEditor
            ref="editor"
            v-model="editText"
            :context="editorContextOf(view)"
            placeholder="Write something… Use @ to mention someone."
            @submit="saveEdit"
          />
          <p v-if="uploading" class="text-sm text-muted" role="status">
            {{ UPLOAD_PENDING_MESSAGE }}
          </p>
          <div class="flex justify-end gap-2">
            <UButton label="Cancel" variant="ghost" color="neutral" :disabled="saving" @click="editing = false" />
            <AppTooltip shortcut="send" text="Save">
              <UButton label="Save" :loading="saving" :disabled="!editText.trim() || uploading" @click="saveEdit" />
            </AppTooltip>
          </div>
        </div>
        <!-- A pending card shows it with a dashed border instead of the bar. -->
        <div
          v-else
          :class="[
            card ? 'mt-1.5' : 'mt-0.5',
            { 'border-l-2 border-dashed border-primary/50 ps-2.5': event.pending && !card },
          ]"
        >
          <div v-if="event.bodyHtml" ref="clampBox" class="relative" :class="{ 'max-h-48 overflow-hidden': clamps }">
            <MarkdownBody :html="event.bodyHtml" />
            <div
              v-if="clamps && overflows"
              class="absolute inset-x-0 bottom-0 bg-linear-to-b from-transparent to-[var(--message-bg,var(--ui-bg))] to-60% pt-8"
            >
              <UButton
                label="Show full description"
                variant="link"
                color="neutral"
                class="px-0"
                @click="showsAll = true"
              />
            </div>
          </div>
          <p v-else-if="event.reviewState && !event.inlineCommentCount" class="text-sm text-muted">No comment.</p>
          <p v-if="event.inlineCommentCount" class="mt-1 text-xs text-muted">
            {{ inlineCommentsLabel(event.inlineCommentCount) }}
          </p>
          <div v-if="chips.length" class="flex flex-wrap gap-1 pt-2">
            <AppTooltip v-for="chip in chips" :key="chip.content" :text="reactorsText(chip)">
              <!-- The tooltip goes on this, because a disabled button gets no pointer events. -->
              <span class="inline-flex" @pointerenter="loadReactors" @focusin="loadReactors">
                <button
                  type="button"
                  class="inline-flex h-6 items-center gap-1 rounded-full border px-2 text-xs tabular-nums transition-colors enabled:hover:bg-elevated disabled:pointer-events-none"
                  :class="
                    chip.viewerReacted
                      ? 'border-primary/60 bg-primary/10 text-highlighted'
                      : 'border-default text-muted'
                  "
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
        </div>
      </div>
    </template>
  </article>
</template>
