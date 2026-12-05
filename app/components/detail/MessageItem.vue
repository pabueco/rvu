<script setup lang="ts">
import { previewOf, shortAgo } from '@core/domain/preview'
import { inlineCommentsLabel } from '@core/domain/threadTimeline'
import type { ThreadView } from '@core/domain/threadView'
import type { ConvEvent } from '@core/domain/types'
import { editKey, editTargetOf } from '@core/drafts/drafts'
import { descriptionEditRequest } from '~/composables/usePrCommands'

/**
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
  card?: boolean
  highlight?: { messageId: string } | null
  /** Where its thread opened, when that's not where the PR's open thread did, as for a step in Catch up. */
  openedAt?: { messageId: string | null }
}>()
const { openedAt: openThreadOpenedAt, currentLinkComments } = useWorkspace()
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
  () => props.openedAt ?? openThreadOpenedAt.value,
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

// A review's inline comments are listed from the chip in its header.
const inlineCount = computed(() => props.event.inlineCommentCount ?? 0)
const reviewIds = computed(() => [props.event.id])
const saysNoComment = computed(() => Boolean(props.event.reviewState) && !props.event.bodyHtml && !inlineCount.value)
// A review with only a verdict and inline comments is all header.
const hasBody = computed(
  () => Boolean(props.event.bodyHtml) || saysNoComment.value || Boolean(props.event.reactions?.length),
)

const absolute = computed(() => new Date(props.event.at).toLocaleString())
const when = computed(() => (props.event.unconfirmed ? 'Sending…' : shortAgo(props.event.at, props.now)))

// A second edit would only type into a draft that sending won't pick up again.
const editSending = computed(() => drafts.value.get(editKey(props.view.pr.key, props.event.id))?.status === 'sending')

// A folded row among cards is inset so its avatar sits on the line, which runs through the cards' avatars.
const layout = computed(() => {
  if (props.card && open.value) return 'message-card'
  if (props.card) return 'grid grid-cols-[1.25rem_minmax(0,1fr)] gap-x-1.5 ps-(--card-inset)'
  return 'grid grid-cols-[1.5rem_minmax(0,1fr)] gap-x-2.5'
})

// The description keeps its headings at full size, as on GitHub.
const markdownVariant = computed(() => (props.view.thread.kind === 'description' ? undefined : 'comment'))

const editing = ref(false)
const editor = ref<{ focusEnd(): void } | null>(null)
const editTarget = computed(() => editTargetOf(props.view.thread.key, props.event))
// One being saved already shows its text, and opens again only if saving fails.
const hasEditDraft = computed(() => {
  const draft = drafts.value.get(editKey(props.view.pr.key, props.event.id))
  return draft !== undefined && draft.status !== 'sending'
})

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

watch(descriptionEditRequest, request => {
  if (props.event.kind === 'description' && request?.prKey === props.event.prKey) void startEdit()
})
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
        <span class="flex items-center gap-1 text-xs text-muted">
          <UIcon v-if="event.unconfirmed" name="i-lucide-loader-circle" class="size-3 animate-spin" />
          <time :datetime="event.at" :title="absolute">{{ when }}</time>
        </span>
        <UIcon name="i-lucide-chevron-right" class="size-3 shrink-0 text-dimmed" />
      </span>
    </button>

    <template v-else>
      <DetailMessageAvatar v-if="!card" :actor="event.actor" />
      <div class="min-w-0">
        <header class="flex h-6 items-center gap-1.5 text-sm whitespace-nowrap" :class="{ 'mb-4': editing || hasBody }">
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
          <DetailInlineCommentsPopover v-if="inlineCount" :pr-key="view.pr.key" :review-ids="reviewIds">
            <UBadge
              variant="soft"
              color="neutral"
              icon="i-lucide-message-square"
              :label="String(inlineCount)"
              role="img"
              :aria-label="inlineCommentsLabel(inlineCount)"
              class="shrink-0"
            />
          </DetailInlineCommentsPopover>
          <AppTooltip v-if="event.pending" text="In your review. Nobody sees it until you submit the review.">
            <UBadge label="Pending" variant="soft" color="draft" />
          </AppTooltip>
          <span class="flex min-w-0 items-center gap-1 truncate text-xs text-muted">
            <UIcon v-if="event.unconfirmed" name="i-lucide-loader-circle" class="size-3 shrink-0 animate-spin" />
            <time :datetime="event.at" :title="absolute">{{ when }}</time>
            <span
              v-if="event.editedAt && !event.unconfirmed"
              :title="`Edited ${new Date(event.editedAt).toLocaleString()}`"
            >
              · edited</span
            >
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
          <DetailMessageActions
            v-if="!editing && !event.unconfirmed"
            :event="event"
            :view="view"
            :edit-sending="editSending"
            @edit="startEdit"
          />
        </header>
        <DetailMessageEditor
          v-if="editing && editTarget"
          ref="editor"
          :target="editTarget"
          :view="view"
          :preview-variant="markdownVariant"
          @close="editing = false"
        />
        <!-- A pending card shows it with a dashed border instead of the bar. -->
        <div
          v-else-if="hasBody"
          :class="[
            card ? 'mt-1.5' : 'mt-0.5',
            { 'border-l-2 border-dashed border-draft/50 ps-2.5': event.pending && !card },
          ]"
        >
          <MarkdownBody v-if="event.bodyHtml" :html="event.bodyHtml" :variant="markdownVariant" />
          <p v-else-if="saysNoComment" class="text-sm text-muted">No comment.</p>
          <DetailMessageReactions :event="event" />
        </div>
      </div>
    </template>
  </article>
</template>

<style scoped>
/* Opaque, so the line stops at the card instead of showing through it. */
.message-card {
  position: relative;
  padding: 0.625rem 0.875rem 0.875rem;
  border: 1px solid color-mix(in oklab, var(--ui-border-accented) 70%, transparent);
  border-radius: 0.5rem;
  background-color: color-mix(in oklab, var(--ui-bg-elevated) 40%, var(--ui-bg));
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
