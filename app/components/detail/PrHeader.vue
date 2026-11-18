<script setup lang="ts">
import { shortAgo } from "@core/domain/preview";
import { PR_STATE_LABELS, prState } from "@core/domain/prStatus";
import { PR_STATE_BADGES } from "~/prStateBadges";
import { shortcutKeys, type ShortcutId } from "~/shortcuts";
import type { TabOption } from "~/components/TabButtons.vue";
import type { PrTab } from "~/composables/useWorkspace";

const { currentPr, selection, snapshots, titleParser, prTab } = useWorkspace();
const commands = usePrCommands();
const files = usePrFiles();

const now = ref(Date.now());
let timer: ReturnType<typeof setInterval>;
onMounted(() => {
  timer = setInterval(() => {
    now.value = Date.now();
  }, 60_000);
});
onUnmounted(() => clearInterval(timer));

const parsed = computed(() =>
  currentPr.value ? titleParser.value(currentPr.value.title) : null,
);

/** What the PR is about leads; where it lives follows. */
const kind = computed(() =>
  [parsed.value?.type, parsed.value?.scope].filter(Boolean).join(" · "),
);

const state = computed(() =>
  currentPr.value ? prState(currentPr.value) : null,
);

const snapshot = computed(() =>
  currentPr.value ? (snapshots.value.get(currentPr.value.key) ?? null) : null,
);

const checks = computed(() => currentPr.value?.signals?.checks ?? null);
const conflicting = computed(
  () => currentPr.value?.signals?.mergeable === "conflicting",
);

const updatedAt = computed(() => currentPr.value?.updatedAt ?? null);
const updatedAgo = computed(() => {
  const ago = updatedAt.value ? shortAgo(updatedAt.value, now.value) : "";
  return ago === "now" ? "updated just now" : `updated ${ago} ago`;
});

const item = (
  shortcut: ShortcutId,
  label: string,
  icon: string,
  onSelect: () => void,
) => ({ label, icon, shortcut, onSelect });

const branchMenu = computed(() => [
  [
    item(
      "copyBranch",
      "Copy branch name",
      "i-lucide-git-branch",
      commands.copyBranch,
    ),
    item(
      "copyCheckout",
      "Copy checkout command",
      "i-lucide-terminal",
      commands.copyCheckout,
    ),
  ],
]);

const inFolder = computed(() => selection.value.kind === "folder");

const tabs = computed<TabOption<PrTab>[]>(() => {
  const { seen, total } = files.progress.value;
  return [
    { value: "conversation", label: "Conversation", shortcut: "goConversation" },
    { value: "files", label: "Files", shortcut: "goFiles", count: total ? `${seen}/${total}` : currentPr.value?.stats?.changedFiles },
  ];
});

const actionsMenu = computed(() => {
  const onGraphite = commands.provider.value === "graphite";
  return [
    ...(inFolder.value
      ? [
          [
            item(
              "goPrView",
              "Open in PR view",
              "i-lucide-git-pull-request",
              commands.openPrView,
            ),
          ],
        ]
      : []),
    [
      item(
        "openPr",
        `Open on ${commands.hostName.value}`,
        "i-lucide-external-link",
        commands.openPr,
      ),
      ...(onGraphite
        ? [
            item(
              "openOnGitHub",
              "Open on GitHub",
              "i-lucide-github",
              commands.openOnGitHub,
            ),
          ]
        : []),
    ],
    [
      item(
        "copyPrLink",
        "Copy link to PR",
        "i-lucide-link",
        commands.copyPrLink,
      ),
      ...(onGraphite
        ? [
            item(
              "copyGitHubLink",
              "Copy link to GitHub",
              "i-lucide-github",
              commands.copyGitHubLink,
            ),
          ]
        : []),
      item(
        "copyTitle",
        "Copy title",
        "i-lucide-text-cursor",
        commands.copyTitle,
      ),
      item(
        "copyBranch",
        "Copy branch name",
        "i-lucide-git-branch",
        commands.copyBranch,
      ),
      item(
        "copyCheckout",
        "Copy checkout command",
        "i-lucide-terminal",
        commands.copyCheckout,
      ),
    ],
    [
      item(
        "refreshPr",
        "Refresh",
        "i-lucide-refresh-cw",
        commands.refresh,
      ),
    ],
  ];
});
</script>


<template>
  <header
    v-if="currentPr && state"
    class="px-4 py-2.5 border-b border-default"
    aria-label="Pull request"
  >
    <div class="flex items-center gap-3">
      <!-- One line: what doesn't fit wraps out of sight, last items first. -->
      <p
        class="flex h-4 min-w-0 flex-1 flex-wrap overflow-hidden text-xs leading-4 whitespace-nowrap text-muted *:min-w-0 *:truncate *:select-text *:not-first:before:mx-1.5 *:not-first:before:text-dimmed *:not-first:before:content-['·']"
      >
        <span v-if="kind" class="text-toned" :title="kind">{{ kind }}</span>
        <span>{{ currentPr.repo }} #{{ currentPr.number }}</span>
        <span v-if="currentPr.author">@{{ currentPr.author.login }}</span>
        <PrStats :stats="currentPr.stats" />
        <span v-if="updatedAt" :title="new Date(updatedAt).toLocaleString()">{{
          updatedAgo
        }}</span>
      </p>
      <div class="flex shrink-0 items-center gap-1.5">
        <ActionsActionMenu :pr="currentPr" />
        <DetailReviewButton v-if="commands.canReview.value" />
        <AppTooltip v-if="inFolder" shortcut="goPrView" text="Open in PR view">
          <UButton
            icon="i-lucide-git-pull-request"
            size="xs"
            variant="ghost"
            color="neutral"
            aria-label="Open in PR view"
            @click="commands.openPrView"
          />
        </AppTooltip>
        <AppTooltip
          shortcut="openPr"
          :text="`Open PR on ${commands.hostName.value}`"
        >
          <UButton
            icon="i-lucide-external-link"
            size="xs"
            variant="ghost"
            color="neutral"
            :aria-label="`Open PR on ${commands.hostName.value}`"
            @click="commands.openPr"
          />
        </AppTooltip>
        <UDropdownMenu :items="actionsMenu" :content="{ align: 'end' }">
          <AppTooltip text="More">
            <UButton
              icon="i-lucide-ellipsis"
              size="xs"
              variant="ghost"
              color="neutral"
              aria-label="More"
            />
          </AppTooltip>
          <template #item-trailing="{ item: entry }">
            <ShortcutKeys
              v-if="entry.shortcut"
              :keys="shortcutKeys(entry.shortcut)"
              class="ms-4"
            />
          </template>
        </UDropdownMenu>
      </div>
    </div>

    <h2
      class="mt-0.5 text-lg font-semibold leading-snug text-highlighted break-words select-text"
      :class="{ 'first-letter:uppercase': parsed?.type }"
    >
      {{ parsed?.description }}
    </h2>

    <div class="mt-2 flex items-center gap-1.5 text-xs">
      <!-- Only the author changes the state here, and nobody changes a merged PR's. -->
      <UBadge
        v-if="state === 'merged' || !commands.isMine.value"
        size="md"
        variant="soft"
        :icon="PR_STATE_BADGES[state].icon"
        :color="PR_STATE_BADGES[state].color"
        :label="PR_STATE_LABELS[state]"
        class="shrink-0"
      />
      <DetailPrStateButton v-else :state="state" />
      <DetailReviewersBadge v-if="snapshot" :snapshot="snapshot" :now="now" />
      <DetailChecksBadge v-if="checks" :checks="checks" />
      <UBadge
        v-if="conflicting"
        size="md"
        variant="soft"
        color="error"
        icon="i-lucide-git-merge-conflict"
        label="Conflicts"
        class="shrink-0"
      />

      <span class="mx-1.5 h-3.5 shrink-0 border-l border-default" aria-hidden="true" />

      <!-- The head branch is the one people copy, so the base gives up its room first. -->
      <span class="flex min-w-0 flex-1 items-center gap-1 font-mono text-muted">
        <UDropdownMenu
          :items="branchMenu"
          :content="{ align: 'start' }"
          :ui="{ content: 'max-w-80' }"
        >
          <UButton
            icon="i-lucide-git-branch"
            trailing-icon="i-lucide-chevron-down"
            size="xs"
            variant="ghost"
            color="neutral"
            :label="currentPr.headRef"
            :title="currentPr.headRef"
            class="-ms-1.5 min-w-0 font-mono font-normal text-toned"
            :ui="{ label: 'truncate', trailingIcon: 'text-dimmed' }"
          />
          <template #content-top>
            <p
              class="px-2.5 py-2 border-b border-default font-mono text-xs text-muted break-words select-text"
            >
              {{ currentPr.headRef }}
            </p>
          </template>
          <template #item-trailing="{ item: entry }">
            <ShortcutKeys
              v-if="entry.shortcut"
              :keys="shortcutKeys(entry.shortcut)"
              class="ms-4"
            />
          </template>
        </UDropdownMenu>
        <UIcon
          name="i-lucide-arrow-right"
          class="size-3 shrink-0 text-dimmed"
          aria-label="into"
        />
        <span
          class="min-w-20 shrink-[100] truncate select-text"
          :title="currentPr.baseRef"
          >{{ currentPr.baseRef }}</span
        >
      </span>
    </div>

    <!-- Tabs only in PR view: a smart folder lists threads, so it's always the conversation there. -->
    <TabButtons
      v-if="!inFolder"
      v-model="prTab"
      :options="tabs"
      label="What to show of the PR"
      class="mt-2 -ms-1.5"
    />
  </header>
</template>
