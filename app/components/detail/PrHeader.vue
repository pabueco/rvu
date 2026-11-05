<script setup lang="ts">
import { shortAgo } from "@core/domain/preview";
import {
  checksBreakdown,
  checksLabel,
  PR_STATE_LABELS,
  prState,
  REVIEW_STATUS_LABELS,
  reviewStatus,
  type ReviewStatus,
} from "@core/domain/prStatus";
import type { CheckSummary } from "@core/domain/types";
import { PR_STATE_BADGES } from "~/prStateBadges";
import { shortcutKeys, type ShortcutId } from "~/shortcuts";

type BadgeColor =
  | "primary"
  | "secondary"
  | "success"
  | "info"
  | "warning"
  | "caution"
  | "error"
  | "neutral";

const { currentPr, selection, snapshots, titleParser } = useWorkspace();
const actions = usePrActions();

const now = ref(Date.now());
let timer: ReturnType<typeof setInterval>;
onMounted(() => {
  timer = setInterval(() => {
    now.value = Date.now();
  }, 60_000);
});
onUnmounted(() => clearInterval(timer));

const REVIEW_BADGES: Record<ReviewStatus, { icon: string; color: BadgeColor }> =
  {
    approved: { icon: "i-lucide-check", color: "success" },
    changes_requested: { icon: "i-lucide-file-diff", color: "caution" },
    review_required: { icon: "i-lucide-eye", color: "warning" },
    review_requested: { icon: "i-lucide-eye", color: "neutral" },
  };

const CHECK_BADGES: Record<
  CheckSummary["state"],
  { icon: string; color: BadgeColor }
> = {
  success: { icon: "i-lucide-circle-check", color: "success" },
  failure: { icon: "i-lucide-circle-x", color: "error" },
  cancelled: { icon: "i-lucide-circle-slash", color: "neutral" },
  pending: { icon: "i-lucide-circle-dashed", color: "warning" },
};

const parsed = computed(() =>
  currentPr.value ? titleParser.value(currentPr.value.title) : null,
);

const kicker = computed(() => {
  const pr = currentPr.value;
  if (!pr) return "";
  return [parsed.value?.type, parsed.value?.scope, `#${pr.number}`, pr.repo]
    .filter(Boolean)
    .join(" · ");
});

const state = computed(() =>
  currentPr.value ? prState(currentPr.value) : null,
);

const review = computed(() => {
  const snapshot = currentPr.value && snapshots.value.get(currentPr.value.key);
  return snapshot ? reviewStatus(snapshot) : null;
});

const reviewers = computed(() =>
  (currentPr.value?.reviewRequests ?? []).map((r) =>
    r.kind === "user" ? `@${r.login}` : r.slug,
  ),
);

const reviewTitle = computed(() =>
  reviewers.value.length
    ? `Requested: ${reviewers.value.join(", ")}`
    : undefined,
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
      actions.copyBranch,
    ),
    item(
      "copyCheckout",
      "Copy checkout command",
      "i-lucide-terminal",
      actions.copyCheckout,
    ),
  ],
]);

const inFolder = computed(() => selection.value.kind === "folder");

const actionsMenu = computed(() => {
  const onGraphite = actions.provider.value === "graphite";
  return [
    ...(inFolder.value
      ? [
          [
            item(
              "goPrView",
              "Open in PR view",
              "i-lucide-git-pull-request",
              actions.openPrView,
            ),
          ],
        ]
      : []),
    [
      item(
        "openPr",
        `Open on ${actions.hostName.value}`,
        "i-lucide-external-link",
        actions.openPr,
      ),
      ...(onGraphite
        ? [
            item(
              "openOnGitHub",
              "Open on GitHub",
              "i-lucide-github",
              actions.openOnGitHub,
            ),
          ]
        : []),
    ],
    [
      item(
        "copyPrLink",
        "Copy link to PR",
        "i-lucide-link",
        actions.copyPrLink,
      ),
      ...(onGraphite
        ? [
            item(
              "copyGitHubLink",
              "Copy link to GitHub",
              "i-lucide-github",
              actions.copyGitHubLink,
            ),
          ]
        : []),
      item(
        "copyTitle",
        "Copy title",
        "i-lucide-text-cursor",
        actions.copyTitle,
      ),
      item(
        "copyBranch",
        "Copy branch name",
        "i-lucide-git-branch",
        actions.copyBranch,
      ),
      item(
        "copyCheckout",
        "Copy checkout command",
        "i-lucide-terminal",
        actions.copyCheckout,
      ),
    ],
  ];
});
</script>

<template>
  <header
    v-if="currentPr && state"
    class="px-4 py-2.75 border-b border-default space-y-2"
    aria-label="Pull request"
  >
    <div class="flex items-start gap-2">
      <div class="flex-1 min-w-0">
        <div
          class="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-dimmed"
        >
          <p class="min-w-0 truncate select-text" :title="kicker">
            {{ kicker }}
          </p>
          <span v-if="currentPr.author" class="select-text"
            >@{{ currentPr.author.login }}</span
          >
          <PrStats :stats="currentPr.stats" />
          <span
            v-if="updatedAt"
            :title="new Date(updatedAt).toLocaleString()"
            >{{ updatedAgo }}</span
          >
        </div>
        <h2
          class="mt-1.5 text-lg font-semibold leading-snug text-highlighted break-words select-text"
          :class="{ 'first-letter:uppercase': parsed?.type }"
        >
          {{ parsed?.description }}
        </h2>
      </div>
      <AppTooltip v-if="inFolder" shortcut="goPrView" text="Open in PR view">
        <UButton
          icon="i-lucide-git-pull-request"
          size="xs"
          variant="soft"
          color="neutral"
          label="PR view"
          class="shrink-0"
          @click="actions.openPrView"
        />
      </AppTooltip>
      <AppTooltip
        shortcut="openPr"
        :text="`Open PR on ${actions.hostName.value}`"
      >
        <UButton
          icon="i-lucide-external-link"
          size="xs"
          variant="soft"
          color="neutral"
          :label="actions.hostName.value"
          class="shrink-0"
          @click="actions.openPr"
        />
      </AppTooltip>
      <UDropdownMenu :items="actionsMenu" :content="{ align: 'end' }">
        <AppTooltip text="PR actions">
          <UButton
            icon="i-lucide-ellipsis"
            size="xs"
            variant="ghost"
            color="neutral"
            class="shrink-0"
            aria-label="PR actions"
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

    <div class="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
      <span class="flex flex-wrap items-center gap-1.5">
        <UBadge
          size="sm"
          variant="subtle"
          :icon="PR_STATE_BADGES[state].icon"
          :color="PR_STATE_BADGES[state].color"
          :label="PR_STATE_LABELS[state]"
        />
        <AppTooltip v-if="review" :text="reviewTitle">
          <UBadge
            size="sm"
            variant="subtle"
            v-bind="REVIEW_BADGES[review]"
            :label="REVIEW_STATUS_LABELS[review]"
          />
        </AppTooltip>
        <AppTooltip
          v-if="checks"
          :text="`${checksBreakdown(checks)}. Open them on GitHub.`"
        >
          <button
            type="button"
            class="inline-flex rounded-md"
            @click="actions.openChecks"
          >
            <UBadge
              size="sm"
              variant="subtle"
              v-bind="CHECK_BADGES[checks.state]"
              :label="checksLabel(checks)"
            />
          </button>
        </AppTooltip>
        <UBadge
          v-if="conflicting"
          size="sm"
          variant="subtle"
          color="error"
          icon="i-lucide-triangle-alert"
          label="Conflicts"
        />
      </span>

      <span class="flex min-w-0 items-center gap-1">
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
            class="min-w-0 max-w-72 font-mono"
            :ui="{ label: 'truncate' }"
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
          class="truncate font-mono select-text"
          :title="currentPr.baseRef"
          >{{ currentPr.baseRef }}</span
        >
      </span>
    </div>
  </header>
</template>
