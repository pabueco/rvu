<script setup lang="ts">
import type { BadgeProps } from '@nuxt/ui'
import { shortAgo } from '@core/domain/preview'
import type { ProgressTone } from '@core/domain/prProgress'
import type { Turn } from '@core/domain/stackTurn'
import { isStatusLoading } from '@core/views/sidebar'
import { authorNames, sharedFacts, type StackView } from '@core/views/stacks'
import { nameEditRequest } from '~/composables/useStackCommands'

// What the stack is and how far along: its facts, its name, then where it stands as one
// chip per turn, most relevant first, with how many PRs each covers. The chips use the
// strip's glyphs, so they double as its legend.
const props = defineProps<{ stack: StackView; currentPrKey?: string | null }>()
const emit = defineEmits<{ highlight: [turn: Turn | null]; open: [prKey: string] }>()
const { viewer, prLoad } = useWorkspace()
const { stackStats } = useFiles()
const { renameStack, regeneratingKey } = useStackNames()
const { ready: canRegenerate } = useLlm()
const commands = useStackCommands()
const attempt = useAttempt()

const now = useNow(60_000)

const TURN_GLYPHS: Record<Turn, ProgressTone> = { yours: 'action', merge: 'ready', waiting: 'waiting', draft: 'draft' }
const TURN_COLORS: Record<Turn, BadgeProps['color']> = {
  yours: 'warning',
  merge: 'success',
  waiting: 'neutral',
  draft: 'neutral',
}

const authors = computed(() => authorNames(props.stack, viewer.value))
const count = computed(() => `${props.stack.members.length} PRs`)
/** The type and labels every PR has, said here once rather than on every row. */
const shared = computed(() => sharedFacts(props.stack.members))
const hasShared = computed(() => Boolean(shared.value.type || shared.value.labels.length))

/** Worded as the PR header words it. */
const updatedAgo = computed(() => {
  const ago = shortAgo(props.stack.updatedAt, now.value)
  return ago === 'now' ? 'updated just now' : `updated ${ago} ago`
})
const updatedAt = computed(() => new Date(props.stack.updatedAt).toLocaleString())

function rename(name: string) {
  if (name === props.stack.title) return
  void attempt(() => renameStack(props.stack, name))
}

const regenerating = computed(() => regeneratingKey.value === props.stack.key)
/** It stays while its spinner turns, where otherwise it only shows on hover like the pencil. */
const regenerateClass = computed(() =>
  regenerating.value ? '' : 'opacity-0 transition-opacity group-hover/title:opacity-100 focus-visible:opacity-100',
)

/** More chips may come while PRs whose status isn't known yet load. */
const loading = computed(() => props.stack.members.some(member => isStatusLoading(member, prLoad.value)))
</script>

<template>
  <div>
    <p class="flex h-4 min-w-0 gap-1.5 overflow-hidden text-xs leading-4 whitespace-nowrap text-muted">
      <span>{{ count }}</span>
      <span class="text-dimmed">·</span>
      <span class="truncate">{{ authors }}</span>
      <span class="text-dimmed">·</span>
      <span class="flex gap-1">
        <span>into</span>
        <code class="font-mono">{{ stack.baseRef }}</code>
      </span>
      <template v-if="stackStats">
        <span class="text-dimmed">·</span>
        <PrStats :stats="stackStats" />
      </template>
      <span class="text-dimmed">·</span>
      <span :title="updatedAt">{{ updatedAgo }}</span>
      <template v-if="hasShared">
        <span class="text-dimmed">·</span>
        <span>on every PR:</span>
        <span v-if="shared.type">{{ shared.type }}</span>
        <template v-for="(label, i) in shared.labels" :key="label.id">
          <span v-if="i || shared.type" class="text-dimmed">·</span>
          <span class="inline-flex items-center gap-1">
            <LabelDot :color="label.color" class="size-1.5" />
            {{ label.name }}
          </span>
        </template>
      </template>
    </p>

    <EditableTitle
      tag="h1"
      class="mt-1"
      :value="stack.title"
      :edit-request="nameEditRequest"
      edit-label="Rename the stack"
      field-label="Stack name"
      @save="rename"
    >
      {{ stack.title }}
      <template v-if="canRegenerate" #actions>
        <AppTooltip text="Regenerate the name">
          <UButton
            icon="i-lucide-sparkles"
            size="sm"
            variant="ghost"
            color="neutral"
            aria-label="Regenerate the name"
            :loading="regenerating"
            :class="regenerateClass"
            @click="commands.regenerateName"
          />
        </AppTooltip>
      </template>
    </EditableTitle>

    <div class="mt-3 flex items-center gap-4">
      <ul class="flex flex-wrap gap-1.5" @mouseleave="emit('highlight', null)">
        <li v-for="bucket in stack.buckets" :key="bucket.turn" @mouseenter="emit('highlight', bucket.turn)">
          <UBadge variant="soft" :color="TURN_COLORS[bucket.turn]" class="gap-1.5" size="lg">
            <template #leading>
              <PrGlyph :tone="TURN_GLYPHS[bucket.turn]" class="scale-90" />
            </template>
            <span class="font-semibold">{{ bucket.label }}</span>
            <span v-if="bucket.waitingFor" class="opacity-80">{{ bucket.waitingFor }}</span>
            <span class="ms-0.5 tabular-nums opacity-70" :aria-label="`${bucket.prKeys.length} PRs`">
              {{ bucket.prKeys.length }}
            </span>
          </UBadge>
        </li>
        <li v-if="loading">
          <USkeleton class="h-[22px] w-28 rounded-md" />
        </li>
      </ul>
      <StacksStrip :stack="stack" :current-pr-key="currentPrKey" class="ms-auto" @open="emit('open', $event)" />
    </div>
  </div>
</template>
