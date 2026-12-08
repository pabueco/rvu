<script setup lang="ts">
import { repoOfPrKey } from '@core/domain/types'
import { plural } from '@core/domain/words'
import type { ActivityEntry, ActivitySection } from '@core/views/activity'

// A run of activity on one PR or stack: its title, which opens it, and its lines, newest
// first. A stack's PRs each head their own lines, so they're told apart by title, not
// only by place, and a line on several of them is headed by their places. Hovering it
// offers to show only this PR or stack. Collapsed, only the title shows.
const props = defineProps<{ entry: ActivityEntry; highlighted: boolean; collapsed?: boolean }>()

const { repos, prHeaderOf } = useWorkspace()
const { followed, repo: pickedRepo, openEntry, follow } = useActivityPage()

/**
 * Only needed to tell repos apart, as the sidebar names them: not with one repo, one picked,
 * or while following, which the page's title already places.
 */
const showsRepo = computed(() => repos.value.length > 1 && !pickedRepo.value && !followed.value)

/** "acme/web · #42", or "#42" where the repo goes without saying. */
function where(prKey: string, what: string) {
  const repo = showsRepo.value ? repoOfPrKey(prKey) : undefined
  return [repo, what].filter(Boolean).join(' · ')
}

function prTitle(prKey: string) {
  const header = prHeaderOf(prKey)
  return { title: header?.title ?? prKey, where: where(prKey, header ? `#${header.number}` : '') }
}

const title = computed(() => {
  const { subject } = props.entry
  if (subject.kind === 'pr') return { kind: 'pr', ...prTitle(subject.prKey) } as const

  const { stack, prKeys } = subject
  // Following a stack, its name is in the page's title. Only a line on several of its PRs is
  // named by the stack then, so the entry is titled by their places.
  if (followed.value) return { kind: 'places', places: spanPlaces(props.entry.sections) } as const

  if (prKeys.length === 1) {
    return { kind: 'stackPr', stack: stack.title, prKey: prKeys[0]!, ...prTitle(prKeys[0]!) } as const
  }
  return { kind: 'stack', title: stack.title, where: where(stack.prKeys[0]!, plural(prKeys.length, 'PR')) } as const
})

/** The places of the lines on several PRs in these sections, bottom first. */
function spanPlaces(sections: ActivitySection[]) {
  const places = sections.flatMap(section => section.lines.flatMap(line => line.span?.places ?? []))
  const unique = new Map(places.map(place => [place.prKey, place]))
  return [...unique.values()].sort((a, b) => a.place - b.place)
}

/**
 * Each section with its heading: its PR, or the places of its line on several. A title that
 * names them already needs no heading under it.
 */
const sections = computed(() => {
  const titled = title.value.kind === 'places' && props.entry.sections.length === 1
  return props.entry.sections.map((section, index) => {
    const heading = titled ? null : headingOf(section)
    return { key: section.key, lines: section.lines, heading, spacing: sectionSpacing(index, heading !== null) }
  })
})

function headingOf(section: ActivitySection) {
  if (section.pr) {
    const header = prHeaderOf(section.pr.prKey)
    return header ? ({ kind: 'pr', ...section.pr, header } as const) : null
  }
  const span = section.lines[0]?.span
  return span ? ({ kind: 'places', places: span.places } as const) : null
}

/** Sections after the first stand apart, and a first one's heading keeps clear of the title. */
function sectionSpacing(index: number, headed: boolean): string {
  if (index > 0) return 'mt-3'
  if (headed) return 'mt-1'
  return ''
}

const followLabel = computed(() =>
  props.entry.subject.kind === 'stack' ? 'Show only this stack' : 'Show only this PR',
)
/** Shown on hover, and while J and K have the entry highlighted. */
const followClass = computed(() =>
  props.highlighted ? '' : 'opacity-0 group-hover/entry:opacity-100 focus-visible:opacity-100',
)
/** What's followed already can't be narrowed to. */
const canFollow = computed(() => !(followed.value && props.entry.subject.kind === 'stack'))

/** One of the entry's PRs in PR view. A stack holds open PRs only, so that's where its PRs open. */
const openPrOf = (prKey: string) => openEntry(props.entry, { kind: 'pr', prKey })

const root = ref<HTMLElement | null>(null)
useScrollIntoView(root, () => props.highlighted, { onAppear: false })

/** A title reads as text until hovered. */
const TITLE_LINK =
  'min-w-0 cursor-pointer rounded-sm text-left decoration-[color:var(--ui-text-dimmed)] underline-offset-3 hover:underline focus-visible:outline-2 focus-visible:outline-primary/50'
</script>

<template>
  <div ref="root" class="group/entry min-w-0">
    <div class="-mx-2 flex min-h-7 items-center gap-2 rounded-md px-2" :class="{ 'list-item-selected': highlighted }">
      <ActivityPlaces v-if="title.kind === 'places'" :places="title.places" />
      <span v-else class="flex min-w-0 items-baseline gap-2">
        <span class="flex min-w-0 items-baseline font-medium text-highlighted">
          <template v-if="title.kind === 'stackPr'">
            <ULink raw :class="[TITLE_LINK, 'shrink-0 text-toned']" @click="openEntry(entry)">
              {{ title.stack }}
            </ULink>
            <span class="mx-1.5 font-normal text-dimmed">/</span>
            <ULink raw :class="[TITLE_LINK, 'truncate']" @click="openPrOf(title.prKey)">{{ title.title }}</ULink>
          </template>
          <ULink v-else raw :class="[TITLE_LINK, 'truncate']" @click="openEntry(entry)">{{ title.title }}</ULink>
        </span>
        <span class="shrink-0 text-sm text-dimmed">{{ title.where }}</span>
      </span>

      <AppTooltip v-if="canFollow" :text="followLabel">
        <UButton
          icon="i-lucide-focus"
          :aria-label="followLabel"
          variant="ghost"
          color="neutral"
          class="-my-1 ms-auto shrink-0"
          :class="followClass"
          @click="follow(entry)"
        />
      </AppTooltip>
    </div>

    <template v-if="!collapsed">
      <div v-for="section in sections" :key="section.key" :class="section.spacing">
        <!-- A step below the title, as the PR view labels its thread groups. -->
        <div v-if="section.heading" class="flex min-w-0 items-center gap-2 text-sm font-medium text-toned">
          <ActivityPlaces v-if="section.heading.kind === 'places'" :places="section.heading.places" />
          <template v-else>
            <StackPlace :place="section.heading.place" :pr="section.heading.header" />
            <ULink raw :class="[TITLE_LINK, 'truncate']" @click="openPrOf(section.heading.prKey)">
              {{ section.heading.header.title }}
            </ULink>
          </template>
        </div>
        <ActivityLine v-for="line in section.lines" :key="line.key" :line="line" class="mt-1" />
      </div>
    </template>
  </div>
</template>
