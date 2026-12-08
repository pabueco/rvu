<script setup lang="ts">
import type { BreadcrumbItem } from '@nuxt/ui'
import { useHotkeys } from '@tanstack/vue-hotkeys'
import { flatLines, type ActivityDay, type ActivityEntry } from '@core/views/activity'
import type { ActivityCategory } from '@core/views/activityLines'
import { ACTIVITY_CATEGORIES } from '~/lib/badges'
import { ALL_REPOS, pickedRepo, repoPickerItems } from '~/lib/repoPicker'
import { clockTime } from '~/lib/time'

// Activity: what happened on the viewer's PRs, by day, newest first, to be read rather than
// worked through. It can narrow to one PR or stack, back to the day it was opened.

const { repos, snapshots, prHeaderOf } = useWorkspace()
const {
  activityFilter,
  setActivityFilter,
  activityCategories,
  setActivityCategories,
  activitySeenAt,
  setActivityRepo,
} = usePreferences()
const {
  page,
  followed,
  flat,
  repo,
  cursor,
  collapsedEntries,
  toggleCollapsed,
  showEarlier,
  openSubject,
  leaveFollow,
  moveSeenToNow,
} = useActivityPage()

const repoItems = computed(() => repoPickerItems(repos.value))
const pickRepo = (value: string) => void setActivityRepo(pickedRepo(value))

const categoryItems = Object.entries(ACTIVITY_CATEGORIES).map(([value, { icon, label }]) => ({ value, icon, label }))
const isCategory = (value: string): value is ActivityCategory => Object.hasOwn(ACTIVITY_CATEGORIES, value)
const pickCategories = (values: string[]) => void setActivityCategories(values.filter(isCategory))

/** What's followed, as the breadcrumb names it and its glyph shows it. */
const followedCrumb = computed(() => {
  const subject = followed.value
  if (!subject) return null
  if (subject.kind === 'stack') {
    return { label: subject.stack.title, glyph: { kind: 'stack', tone: subject.stack.tone } as const }
  }
  return {
    label: prHeaderOf(subject.prKey)?.title ?? subject.prKey,
    glyph: { kind: 'pr', prKey: subject.prKey } as const,
  }
})

/** At the title's size. Only the followed crumb gives way to a narrow window. */
const crumbUi = { item: 'shrink-0 last:shrink', link: 'text-xl', separatorIcon: 'size-5' }
/** The wrapper starts level with the circle, so the circle's middle meets the title row's (both 28px). */
const timelineUi = { wrapper: 'min-w-0 mt-0 pb-5' }

// UBreadcrumb renders a crumb with only an onClick as a span, which a keyboard can't reach,
// so "Activity" gets a link inside.
const crumbs = computed<BreadcrumbItem[]>(() =>
  followedCrumb.value
    ? [
        { label: 'Activity', slot: 'activity' },
        { label: followedCrumb.value.label, slot: 'followed' },
      ]
    : [],
)

/** Where what's followed has its own page. A PR that isn't open has none here, so it's GitHub's. */
const openButton = computed(() => {
  const subject = followed.value
  if (!subject) return null

  const open = () => openSubject(subject)
  if (subject.kind === 'stack') return { label: 'Open in stack view', icon: 'i-lucide-layers', open }
  if (snapshots.value.get(subject.prKey)?.pr.status === 'open') {
    return { label: 'Open in PR view', icon: 'i-lucide-git-pull-request', open }
  }
  return { label: 'Open on GitHub', icon: 'i-lucide-external-link', open }
})

/** In blue, as the unread dots, since it marks what's new to the viewer. */
const seenSeparator = computed(() => ({
  label: activitySeenAt.value ? `You were here · ${clockTime(activitySeenAt.value)}` : '',
  color: 'primary' as const,
  ui: { label: 'text-sm text-primary' },
}))

/**
 * A day's entries on its rail. "You were here" ends the newest entry from before that time, so the
 * rail runs on through it, as in one story. When that's the day's first, it sits under the heading.
 */
const timelineItems = (day: ActivityDay) =>
  day.entries.map((entry, index) => {
    const collapsed = collapsedEntries.value.has(entry.key)
    return {
      entry,
      value: entry.key,
      seenAfter: index === (day.seenBefore ?? 0) - 1,
      collapsed,
      toggleLabel: collapsed ? 'Expand' : 'Collapse',
    }
  })

/**
 * Following one PR, a day's lines read without a rail, newest first like the rest of the page.
 * Each line is its own entry, so "You were here" sits above the newest one from before it.
 */
const flatDay = (day: ActivityDay) =>
  flatLines(day).map((line, index) => ({ line, seenAfter: index === (day.seenBefore ?? 0) - 1 }))

const glyphOf = ({ subject }: ActivityEntry) =>
  subject.kind === 'stack'
    ? ({ kind: 'stack', tone: subject.stack.tone } as const)
    : ({ kind: 'pr', prKey: subject.prKey } as const)

const showEarlierLabel = computed(() => (page.value.earlier ? `Show ${page.value.earlier.name}` : null))

const endText = computed(() => {
  switch (page.value.end) {
    case 'twoWeeks':
      return 'That’s two weeks. Older activity is on each PR.'
    case 'prStart':
      return 'The PR started here.'
    case null:
      return null
  }
})

// "You were here" moves up to now when the viewer leaves, so it stays put while they read.
const windowFocused = useWindowFocus()
watch(windowFocused, focused => {
  if (!focused) moveSeenToNow()
})
onBeforeUnmount(moveSeenToNow)

// Escape leaves following, unless something else, such as an open menu, used it.
useHotkeys([
  {
    hotkey: 'Escape',
    callback: () => {
      if (followed.value) leaveFollow()
    },
    options: { ignoreInputs: true, ignoreDefaultPrevented: true, preventDefault: false, stopPropagation: false },
  },
])
</script>

<template>
  <section class="flex min-h-0 flex-1 flex-col" aria-label="Activity">
    <!-- Stays put while the days scroll under it, edged as the PR and stack pages' bars are. -->
    <header class="flex h-11 shrink-0 items-center gap-2 border-b border-default px-5">
      <template v-if="followedCrumb">
        <UBreadcrumb :items="crumbs" color="neutral" class="min-w-0" :ui="crumbUi">
          <template #activity="{ item }: { item: BreadcrumbItem }">
            <ULink
              raw
              class="cursor-pointer rounded-md hover:text-default focus-visible:outline-2 focus-visible:outline-primary/50"
              @click="leaveFollow"
            >
              {{ item.label }}
            </ULink>
          </template>
          <template #followed-leading>
            <StatusGlyph :subject="followedCrumb.glyph" />
          </template>
        </UBreadcrumb>
        <span class="flex-1" />
      </template>

      <template v-else>
        <h2 class="mr-4 text-xl font-semibold text-highlighted">Activity</h2>
        <USelect
          v-if="repos.length > 1"
          :model-value="repo ?? ALL_REPOS"
          :items="repoItems"
          variant="ghost"
          :ui="{ base: 'text-muted', content: 'min-w-fit' }"
          aria-label="Repo"
          @update:model-value="pickRepo($event as string)"
        />
        <div class="grid flex-1 place-items-center">
          <RoleFilter
            v-if="page.roleCounts"
            :model-value="activityFilter"
            :counts="page.roleCounts"
            keyed
            @update:model-value="setActivityFilter"
          />
        </div>
      </template>

      <ActivityPeopleSelect />
      <USelectMenu
        :model-value="activityCategories"
        :items="categoryItems"
        value-key="value"
        multiple
        :search-input="false"
        placeholder="Everything"
        icon="i-lucide-list-filter"
        variant="ghost"
        :ui="{ base: 'text-muted', placeholder: 'text-muted', content: 'min-w-60' }"
        aria-label="What"
        @update:model-value="pickCategories"
      />

      <UButton
        v-if="openButton"
        :label="openButton.label"
        :icon="openButton.icon"
        variant="soft"
        color="neutral"
        class="ms-2"
        @click="openButton.open"
      />
    </header>

    <div class="min-h-0 flex-1 overflow-y-auto px-5 pb-4">
      <div class="mx-auto max-w-[780px]">
        <section v-for="day in page.days" :key="day.date" :aria-label="day.name">
          <!-- The date sits on the right, over the lines' times, so when reads down one edge. -->
          <div class="flex items-baseline gap-3 pt-5 pb-3">
            <h3 class="font-semibold text-highlighted">{{ day.name }}</h3>
            <USeparator class="flex-1 self-center" :ui="{ border: 'border-accented' }" />
            <span class="text-sm text-muted tabular-nums">{{ day.label }}</span>
          </div>

          <p v-if="!day.entries.length" class="pb-2 text-sm text-muted">Nothing yet today.</p>
          <USeparator v-if="day.seenBefore === 0" v-bind="seenSeparator" class="pb-3" />

          <div v-if="flat" class="space-y-2">
            <template v-for="{ line, seenAfter } in flatDay(day)" :key="line.key">
              <ActivityLine :line="line" :highlighted="line.key === cursor" />
              <USeparator v-if="seenAfter" v-bind="seenSeparator" class="py-3" />
            </template>
          </div>

          <UTimeline v-else :items="timelineItems(day)" size="sm" :ui="timelineUi">
            <template #indicator="{ item }">
              <!-- Hovered, the glyph gives way to the chevron that folds the entry to its headline. -->
              <AppTooltip :text="item.toggleLabel" side="left">
                <button
                  type="button"
                  class="group/fold grid size-full cursor-pointer place-items-center rounded-full focus-visible:outline-2 focus-visible:outline-primary/50"
                  :aria-label="item.toggleLabel"
                  :aria-expanded="!item.collapsed"
                  @click="toggleCollapsed(item.entry.key)"
                >
                  <!-- A size up from the sidebar's glyphs, as the circle around it is. -->
                  <StatusGlyph
                    :subject="glyphOf(item.entry)"
                    class="scale-125 group-hover/fold:hidden group-focus-visible/fold:hidden"
                  />
                  <UIcon
                    name="i-lucide-chevron-right"
                    class="hidden size-4 text-muted transition-transform group-hover/fold:block group-focus-visible/fold:block"
                    :class="{ 'rotate-90': !item.collapsed }"
                  />
                </button>
              </AppTooltip>
            </template>
            <template #wrapper="{ item }">
              <ActivityEntry :entry="item.entry" :highlighted="item.entry.key === cursor" :collapsed="item.collapsed" />
              <USeparator v-if="item.seenAfter" v-bind="seenSeparator" class="pt-5" />
            </template>
          </UTimeline>
        </section>

        <div class="pt-4 pb-6">
          <UButton
            v-if="showEarlierLabel"
            :label="showEarlierLabel"
            variant="link"
            color="neutral"
            class="px-0"
            @click="showEarlier"
          />
          <p v-else-if="endText" class="text-sm text-dimmed">{{ endText }}</p>
        </div>
      </div>
    </div>
  </section>
</template>
