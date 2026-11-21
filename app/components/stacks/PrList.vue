<script setup lang="ts">
import { describeReviewers, type Reviewer } from '@core/domain/reviewers'
import type { Turn } from '@core/domain/stackTurn'
import type { StackPr } from '@core/views/stacks'
import { PROGRESS_LABEL_CLASSES } from '~/progressStyles'

// A stack's PRs, top first, each with its status glyph on a rail that shows what it's
// stacked on. Side branches get lanes of their own, and their line curves into their parent.
const props = defineProps<{
  members: StackPr[]
  currentPrKey?: string | null
  /** Dims the PRs in other turns. */
  highlight?: Turn | null
}>()
const emit = defineEmits<{ open: [prKey: string] }>()
const { viewer, prLoad } = useWorkspace()
const copy = useCopy()

const ROW = 44
const TRUNK = 24
const LANE = 14
/** How far a line stays clear of a glyph's center. */
const CLEAR = 9

const laneX = (depth: number) => 12 + depth * LANE
const rowY = (index: number) => index * ROW + ROW / 2
const railWidth = computed(() => laneX(Math.max(0, ...props.members.map(m => m.branchDepth))) + 12)
const trunkY = computed(() => props.members.length * ROW + TRUNK / 2)

/** Line segments between glyphs, so a line never runs under one. */
const paths = computed(() => {
  const index = new Map(props.members.map((m, i) => [m.pr.key, i]))
  const segments: string[] = []
  props.members.forEach((member, i) => {
    const parentIndex = member.parentKey ? index.get(member.parentKey) : undefined
    const x = laneX(member.branchDepth)
    const from = rowY(i) + CLEAR
    if (parentIndex === undefined) {
      segments.push(`M${x} ${from} V${trunkY.value - 5}`)
      return
    }
    const parentX = laneX(props.members[parentIndex]!.branchDepth)
    const to = rowY(parentIndex) - CLEAR
    if (parentX === x) segments.push(`M${x} ${from} V${to}`)
    else segments.push(`M${x} ${from} V${to - 12} C${x} ${to - 2} ${parentX} ${to - 8} ${parentX} ${to}`)
  })
  return segments
})

const pending = (m: StackPr) => prLoad.value[m.pr.key] === 'loading'
const isViewer = (login: string | undefined) => login?.toLowerCase() === viewer.value?.login.toLowerCase()

/** People get their picture, teams the team icon. */
const reviewerActor = (r: Reviewer) => ({ login: r.name, kind: r.kind === 'bot' ? 'bot' as const : 'user' as const })
const VERDICT_DOTS: Partial<Record<Reviewer['state'], string>> = {
  approved: 'bg-success',
  changes_requested: 'bg-caution',
}

/** What the PR is about, after its number: "#12 · feat · app". */
const kindOf = (m: StackPr) => [m.title.type, m.title.scope].filter(Boolean).join(' · ')
</script>

<template>
  <div class="relative" :style="{ '--rail': `${railWidth}px` }">
    <svg
      class="pointer-events-none absolute left-0 top-0 z-10 text-(--ui-border-accented)"
      :width="railWidth"
      :height="trunkY + 6"
      aria-hidden="true"
    >
      <path v-for="(d, i) in paths" :key="i" :d="d" fill="none" stroke="currentColor" stroke-width="1.5" />
      <rect :x="laneX(0) - 4" :y="trunkY - 4" width="8" height="8" rx="2" class="fill-(--ui-text-dimmed)" />
    </svg>

    <ol>
      <li
        v-for="member in members"
        :key="member.pr.key"
        class="relative grid h-11 cursor-default grid-cols-[var(--rail)_minmax(0,3fr)_120px_minmax(0,2fr)_64px_64px_84px] items-center gap-x-3 rounded-md pe-3 text-[13px] transition-opacity"
        :class="[
          member.pr.key === currentPrKey ? 'list-item-selected' : 'hover:bg-elevated/50',
          highlight && member.turn !== highlight ? 'opacity-30' : '',
        ]"
        @click="emit('open', member.pr.key)"
      >
        <span class="relative z-20 flex h-full items-center" :style="{ paddingLeft: `${laneX(member.branchDepth) - 7}px` }">
          <USkeleton v-if="pending(member) && !member.loaded && !member.progress" class="size-3.5 rounded-full" />
          <SidebarPrGlyph v-else :tone="member.progress?.tone ?? null" />
        </span>

        <span class="min-w-0">
          <AppTooltip :text="member.pr.title">
            <button
              type="button"
              class="block w-full truncate text-left leading-[18px]"
              :class="[member.pr.isDraft ? 'text-muted' : 'text-highlighted', { 'first-letter:uppercase': member.title.type }]"
              :aria-current="member.pr.key === currentPrKey ? 'page' : undefined"
              @click.stop="emit('open', member.pr.key)"
            >
              {{ member.title.description }}
            </button>
          </AppTooltip>
          <span class="flex items-center gap-1 text-xs text-muted">
            <AppTooltip text="Copy link to PR">
              <button type="button" class="tabular-nums hover:text-default" @click.stop="copy(member.pr.url, 'link to PR')">
                #{{ member.pr.number }}
              </button>
            </AppTooltip>
            <span v-if="kindOf(member)" class="truncate">· {{ kindOf(member) }}</span>
          </span>
        </span>

        <span class="flex min-w-0 items-center gap-1.5">
          <DetailMessageAvatar :actor="member.pr.author" small />
          <span class="truncate" :class="isViewer(member.pr.author?.login) ? 'font-medium text-highlighted' : 'text-default'">
            {{ isViewer(member.pr.author?.login) ? 'You' : member.pr.author?.login }}
          </span>
        </span>

        <span class="min-w-0">
          <USkeleton v-if="pending(member) && !member.loaded && !member.progress" class="h-3 w-32" />
          <AppTooltip v-else :text="member.progress?.label">
            <span
              class="block truncate"
              :class="member.progress ? PROGRESS_LABEL_CLASSES[member.progress.tone] ?? 'text-muted' : 'text-dimmed'"
            >{{ member.progress?.label ?? '—' }}</span>
          </AppTooltip>
        </span>

        <span class="flex min-w-0 items-center">
          <USkeleton v-if="pending(member) && !member.loaded" class="h-3 w-12" />
          <AppTooltip v-else-if="member.progress?.people.length" :text="describeReviewers(member.progress.people)">
            <span class="flex -space-x-1">
              <span v-for="r in member.progress.people.slice(0, 3)" :key="r.name" class="relative">
                <UIcon v-if="r.kind === 'team'" name="i-lucide-users" class="size-[18px] text-muted" />
                <DetailMessageAvatar v-else :actor="reviewerActor(r)" small />
                <span
                  v-if="VERDICT_DOTS[r.state]"
                  class="absolute -bottom-0.5 -right-0.5 size-2 rounded-full ring-2 ring-(--ui-bg)"
                  :class="VERDICT_DOTS[r.state]"
                />
              </span>
            </span>
          </AppTooltip>
        </span>

        <span class="flex items-center text-xs">
          <USkeleton v-if="pending(member) && !member.pr.signals" class="h-3 w-10" />
          <SidebarPrSignals v-else :item="member" checks-popover />
        </span>

        <span class="flex justify-end text-xs">
          <USkeleton v-if="pending(member) && !member.pr.stats" class="h-3 w-14" />
          <PrStats v-else :stats="member.pr.stats" hide-files />
        </span>
      </li>
    </ol>
    <div class="flex h-6 items-center font-mono text-xs text-muted" :style="{ paddingLeft: `${railWidth + 12}px` }">
      {{ members.at(-1)?.pr.baseRef }}
    </div>
  </div>
</template>
