<script setup lang="ts">
import { previewOf, shortAgo } from '@core/domain/preview'
import { REACTIONS, reactorsLabel } from '@core/domain/reactions'
import { inlineCommentsLabel } from '@core/domain/threadTimeline'
import type { ThreadView } from '@core/domain/threadView'
import type { ConvEvent, ReactorLists } from '@core/domain/types'
import { editKey } from '@core/drafts/drafts'

/**
 * `clamped` cuts a long text short until asked for the rest, as the description is in the main thread.
 * `card` draws an open message as a card, as the Conversation tab does. A Files tab thread is a card
 * already, so its messages aren't.
 * `highlight` is the message the thread was just opened at. Each opening hands a new one, so the same
 * message opened again lights up again.
 */
const props = defineProps<{
  event: ConvEvent
  view: ThreadView
  counted: boolean
  now: number
  clamped?: boolean
  card?: boolean
  highlight?: { messageId: string } | null
}>()
const { react, reactorsOf } = useMessageActions()
const { openedAt, currentLinkComments } = useWorkspace()
const { drafts } = useDrafts()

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

const article = ref<HTMLElement | null>(null)
const highlighted = ref(false)
watch(
  () => props.highlight,
  async highlight => {
    if (highlight?.messageId !== props.event.id) {
      highlighted.value = false
      return
    }

    // Taking the class off first, with a layout between, restarts the animation on a message opened again.
    highlighted.value = false
    await nextTick()
    // Another message may have been opened meanwhile.
    if (props.highlight?.messageId !== props.event.id) return
    void article.value?.getBoundingClientRect()
    highlighted.value = true
  },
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

// The description keeps its headings at full size, as on GitHub.
const markdownVariant = computed(() => (props.view.thread.kind === 'description' ? undefined : 'comment'))

const editing = ref(false)
const editor = ref<{ focusEnd(): void } | null>(null)
const hasEditDraft = computed(() => drafts.value.has(editKey(props.view.pr.key, props.event.id)))

// An edit left unfinished opens again, wherever it was left.
watch(
  hasEditDraft,
  has => {
    if (has) editing.value = true
  },
  { immediate: true },
)
watch(
  editing,
  on => {
    if (on) open.value = true
  },
  { immediate: true },
)

async function startEdit() {
  editing.value = true
  await nextTick()
  editor.value?.focusEnd()
}
</script>

<template>
  <article
    ref="article"
    class="group/message"
    :class="[layout, { 'message-highlight': highlighted }]"
    :data-collapsed="open ? undefined : ''"
    :data-pending="event.pending ? '' : undefined"
    @animationend.self="highlighted = false"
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
        <InlineTag v-if="isBot" class="text-muted">bot</InlineTag>
        <DetailReviewBadge v-if="event.reviewState" :state="event.reviewState" />
        <span class="min-w-0 flex-1 truncate text-muted">{{ preview }}</span>
        <time :datetime="event.at" :title="absolute" class="text-xs text-muted">{{ shortAgo(event.at, now) }}</time>
        <UIcon name="i-lucide-chevron-right" class="size-3 shrink-0 text-dimmed" />
      </span>
    </button>

    <template v-else>
      <DetailMessageAvatar v-if="!card" :actor="event.actor" />
      <div class="min-w-0">
        <header class="flex h-6 items-center gap-1.5 text-sm whitespace-nowrap mb-4">
          <DetailMessageAvatar v-if="card" :actor="event.actor" size="card" />
          <span class="min-w-0 truncate font-semibold text-highlighted select-text">{{ author }}</span>
          <InlineTag v-if="isBot" class="shrink-0 text-muted">bot</InlineTag>
          <span
            v-if="linkGroup"
            class="flex min-w-0 items-center gap-1 text-muted"
            :title="`Shown as ${linkGroup} above the threads`"
          >
            <UIcon name="i-lucide-link" class="size-3" />{{ linkGroup }}
          </span>
          <span v-if="event.kind === 'description'" class="min-w-0 truncate text-muted">opened this PR</span>
          <DetailReviewBadge v-if="event.reviewState" :state="event.reviewState" />
          <AppTooltip v-if="event.pending" text="In your review. Nobody sees it until you submit the review.">
            <UBadge label="Pending" variant="soft" color="draft" />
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
        <DetailMessageEditor
          v-if="editing"
          ref="editor"
          :event="event"
          :view="view"
          :preview-variant="markdownVariant"
          @close="editing = false"
        />
        <!-- A pending card shows it with a dashed border instead of the bar. -->
        <div
          v-else
          :class="[
            card ? 'mt-1.5' : 'mt-0.5',
            { 'border-l-2 border-dashed border-draft/50 ps-2.5': event.pending && !card },
          ]"
        >
          <div v-if="event.bodyHtml" ref="clampBox" class="relative" :class="{ 'max-h-48 overflow-hidden': clamps }">
            <MarkdownBody :html="event.bodyHtml" :variant="markdownVariant" />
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
                <!-- Without the right to react the chips still show the count, so they shouldn't look faded. -->
                <UButton
                  size="xs"
                  :color="chip.viewerReacted ? 'primary' : 'neutral'"
                  :variant="chip.viewerReacted ? 'subtle' : 'outline'"
                  class="rounded-full tabular-nums disabled:cursor-default disabled:opacity-100"
                  :aria-label="`${chip.label}: ${chip.count}`"
                  :aria-pressed="chip.viewerReacted"
                  :disabled="!event.remote?.can.react"
                  @click="react(event, chip.content)"
                >
                  <span aria-hidden="true">{{ chip.emoji }}</span>
                  <span>{{ chip.count }}</span>
                </UButton>
              </span>
            </AppTooltip>
          </div>
        </div>
      </div>
    </template>
  </article>
</template>

<style scoped>
/*
 * Opaque, so the line stops at the card instead of showing through it. A clamped
 * description fades into `--message-bg`, falling back to the page outside a card.
 */
.message-card {
  --message-bg: color-mix(in oklab, var(--ui-bg-elevated) 40%, var(--ui-bg));
  position: relative;
  padding: 0.625rem 0.875rem 0.875rem;
  border: 1px solid color-mix(in oklab, var(--ui-border-accented) 70%, transparent);
  border-radius: 0.5rem;
  background-color: var(--message-bg);
}
.message-card[data-pending] {
  border-style: dashed;
  border-color: color-mix(in oklab, var(--ui-draft) 50%, transparent);
}

/* Says which message a thread opened at, in the colors of the selected card. */
.message-highlight {
  border-radius: 2px;
  outline: 1px solid transparent;
  outline-offset: 6px;
  animation: message-highlight 2s ease-out;
}
@keyframes message-highlight {
  0%,
  35% {
    background-color: color-mix(in oklab, var(--ui-primary) 8%, transparent);
    box-shadow: 0 0 0 6px color-mix(in oklab, var(--ui-primary) 8%, transparent);
    outline-color: color-mix(in oklab, var(--ui-primary) 45%, transparent);
  }
  100% {
    background-color: transparent;
    box-shadow: 0 0 0 6px transparent;
    outline-color: transparent;
  }
}
/* A card keeps its background, which the line would otherwise show through. */
.message-card.message-highlight {
  border-radius: 0.5rem;
  outline-offset: 3px;
  animation-name: message-card-highlight;
}
@keyframes message-card-highlight {
  0%,
  35% {
    box-shadow: 0 0 0 3px color-mix(in oklab, var(--ui-primary) 8%, transparent);
    outline-color: color-mix(in oklab, var(--ui-primary) 45%, transparent);
  }
  100% {
    box-shadow: 0 0 0 3px transparent;
    outline-color: transparent;
  }
}
</style>
