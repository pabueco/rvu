# CLAUDE.md

## Guiding principle

Aim for a clean, maintainable architecture and clean, readable code. Keep it as simple as the problem allows, but not so simple that the next change becomes hard. Never give up a clean architecture just to make a feature simpler.

## Architecture

- Give each module, component and function one clear responsibility. Keep the boundaries between layers clean, and make dependencies point one way.
- Put new code where it naturally belongs and follow the patterns the codebase already uses. If you introduce a new pattern, there should be a real reason for it.
- Keep code that changes together in one place. Don't split one concern across many files just to make the files smaller.
- Separate pure logic from side effects (I/O, network, persistence, UI) wherever it's cheap to do so. That keeps logic easy to test and change.
- Reuse before you write. If something close already exists but behaves slightly differently, adjust it cleanly to cover both cases instead of writing a second implementation. Keep them separate only if merging would tangle two different jobs.
- Share what you write. When new code does what is already duplicated elsewhere, switch those places over to it in the same change.

## Code

- Optimize for the reader. Use descriptive names, write straightforward control flow and keep functions small and focused. Avoid very dense code, add spacing between logical blocks.
- Prefer explicit, obvious code over clever code. Return early instead of nesting deeply.
- Use types to make invalid states hard to represent. Avoid `any` and unchecked casts.
- Write comments that explain *why*, not *what*. If code needs a comment to explain what it does, simplify the code first.
- Delete dead code and unused exports rather than keeping them "just in case".
- Handle errors where you can do something meaningful about them. Don't swallow them silently.

## Frontend

- Load the `nuxt-ui` and `vue-best-practices` skills before working on the frontend. Also load `vue-pinia-best-practices` for stores, `vue-testing-best-practices` for component tests and `vue-debug-guides` for Vue runtime issues.
- Prefer Nuxt UI components over custom HTML and CSS.
- Styles live with their component, in `<style scoped>`. `main.css` holds only theme tokens and truly global rules, and `markdown.css` the rules for rendered markdown. A child's root gets the parent's scope id, but its inner elements don't.
- Look for a shared definition before writing one:
  - Icon, color and label maps go in `app/lib/badges.ts`, keyed `icon`, `color` (a Nuxt UI color) and `text` (a text class). Bind them field by field, not with `v-bind`.
  - Counted words use `plural()`.
  - Repeated UI behavior has a composable: `useScrollIntoView`, `useElementWidth`, `useBusy`, `useAttempt` for error toasts, and `useWindowFocus`.
  - Repeated controls have a component: `SegmentedControl`, `settings/PictureChoice` and `InlineTag`.
- Colors carry meaning. Primary (blue) means something needs the user (and, as a focus ring, where the keys act), `draft` (fuchsia) the user's own unsent writing (in Documents, pink marks the user's own comments), secondary (violet) merged, and caution (orange) blocked, or an agent disagreeing. In Documents, yellow (warning) marks what changed since the last round. Give a new color a meaning before using it.
- Settings go through `usePreferences()`. Declare a new one with `persistedSetting` in `app/composables/preferences/`, and don't hand-write loading and saving.
- Where files go:
  - A component's folder becomes its name prefix (`stacks/PrRow.vue` is `<StacksPrRow>`), so shared pieces sit at the top level.
  - `components/` holds only `.vue` files, their stories, and the helpers private to one folder.
  - Anything shared goes in `app/lib/` (not `app/utils/`, which Nuxt auto-imports), composables in `app/composables/`.
  - Tauri is reached only through `app/platform/`.
- Templates read top to bottom:
  - Derive classes, labels and sentences in `<script>`, with no nested ternaries or `}}<template>` whitespace tricks in markup.
  - Vue drops whitespace-only text between elements when it contains a newline, so put a separator like ` · ` in its own span.
- Split a component when it holds a separable job. The child calls the composables it needs itself, instead of being handed a controller through props.
- To check the UI, `scripts/drive.sh` drives a debug build on a copy of the data. Build it with `--config '{"identifier":"dev.pabueco.rvu.drive"}'`, so it never shares the installed app's storage.
- Using Nuxt documentation from https://nuxt.com/llms.txt
- Follow complete Nuxt guidelines from https://nuxt.com/llms-full.txt

### Storybook

- Stories sit next to their component as `Name.stories.ts`, written as CSF factories: `preview.meta({ component })` and `meta.story({ ... })`, with the preview imported from `.storybook/preview`.
- A story's name is the state it shows, in the app's words: `Empty`, `FirstSync`, `SyncFailed`. Never `Default` or `Variant2`.
- Primitives take their props as `args`, so Controls work. Composites get their state from `withWorkspace({ ... })` decorators, which write the app's own state refs, so the real views derive from them, and sit in an `inFrame('w-[…] h-[…]')` box the size the app gives them. A meta's seed applies first and a story's adds to it. Preferences go in the seed's `setup` through their own `set()`, and a dialog opens by setting its `useAppDialogs()` ref there.
- A story that renders a Nuxt UI component itself imports it from `@nuxt/ui/components/<Name>.vue`. `#components` breaks the static build.
- Shared sample data lives in `.storybook/fixtures/`, with times relative to now. Add to it instead of inventing data in a story.
- Each story starts from a fresh workspace, closed dialogs and default preferences, which `resetWorkspace()` and `resetPreferences()` in `.storybook/workspace.ts` list by hand: a new state ref, dialog or feature-loaded preference goes there too. State private to a composable, such as the picked file or a filter, carries over, so a story that depends on it sets it in its seed.
- Tauri is replaced by `.storybook/platform/`, and the services by `.storybook/services.ts`. Avatars come from `.storybook/avatars.ts`, made up from each login, so no real faces show. The store writes to an empty database, so saving works and reads come back empty, apart from settings. Other GitHub calls fail, which the app shows as a sync error. Only repo suggestions answer, from the seed. Git answers from the seed too: worktrees from `worktrees`, and the commit graph, diffs and merges from `history`, whose missing commits no fetch brings. File texts come from `files`, for commits the history has. A `history` seed also gives every repo its checkout, with an `origin` remote pointing at the repo. Live flows (sync, send, adding a repo) are the scenario tests' job.
- A new or changed component with visible states gets or updates its stories in the same change.
- Not covered: the menu bar's `TrayPanel`, which only shows what the main window sends it, and a run's live terminal output.
- To check a UI change, run `pnpm storybook` and screenshot `http://localhost:6006/iframe.html?id=<folder>-<name>--<story>&viewMode=story&globals=theme:dark` with headless Chromium: `chrome-headless-shell --headless --window-size=1280,800 --virtual-time-budget=20000 --screenshot=out.png <url>`, from `~/Library/Caches/ms-playwright/`. Prefer this to `drive.sh` unless the check needs real data or the native window.
- `storybook tools docs …` and the MCP docs tools don't know the components: `@nuxtjs/storybook` generates no components manifest.
- `h3` 1.x is a direct dev dependency only because the `@nuxtjs/storybook` alpha otherwise resolves the hoisted h3 2, which breaks Nuxt in stories. Drop it once that's fixed upstream.

## Avoid overengineering

- Build for today's requirements. Don't add abstractions, options, generics, layers or extension points for hypothetical future needs.
- Don't cover every last edge case or add safeguards for theoretical, unproven or unlikely problems.
- Weigh duplication by its size before abstracting. A few repeated lines can stay even at three copies, since a little duplication is cheaper than the wrong abstraction. A substantial piece of logic or a component should already be shared at its second copy.
- No wrappers, factories, interfaces or config that have exactly one trivial use and add nothing.
- Don't pull in a dependency for something a few lines of code can do (~10 lines). However if there is a popular and maintained library that replace/avoid writing a 100 line custom implementation we should consider it, just ask the user.
- Every piece of complexity has to earn its place. If you can't say what it buys, leave it out.

## Simple but adjustable

- Simple doesn't mean rigid. Avoid hard-coding things that are clearly expected to vary, and avoid tangling unrelated concerns together. Those make later changes expensive.
- The goal is code that's easy to change, not code that anticipates every change. Clear structure and good names usually make the code easier to extend than speculative hooks do.
- When a new requirement doesn't fit the existing design, refactor the design to fit it instead of bolting it on.

## Scope

- Keep changes focused on the task. Don't refactor unrelated code along the way. Mention it instead if it's worth doing.
- The exception is duplication your change can remove: when you add or change something that existing code duplicates, move that code onto it, even outside the task's area. Clean up nothing beyond that.
- Before you finish, reread the change and ask whether it could be simpler.
