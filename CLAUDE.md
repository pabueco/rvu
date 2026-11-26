# CLAUDE.md

## Guiding principle

Aim for a clean, maintainable architecture and clean, readable code. Keep it as simple as the problem allows, but not so simple that the next change becomes hard.

## Architecture

- Give each module, component and function one clear responsibility. Keep the boundaries between layers clean, and make dependencies point one way.
- Put new code where it naturally belongs and follow the patterns the codebase already uses. If you introduce a new pattern, there should be a real reason for it.
- Keep code that changes together in one place. Don't split one concern across many files just to make the files smaller.
- Separate pure logic from side effects (I/O, network, persistence, UI) wherever it's cheap to do so. That keeps logic easy to test and change.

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
- Colors carry meaning. Primary (blue) means something needs the user, `draft` (fuchsia) the user's own unsent writing, secondary (violet) merged, and caution (orange) blocked. Give a new color a meaning before using it.
- Settings go through `usePreferences()`. Declare a new one with `persistedSetting` in `app/composables/preferences/`, and don't hand-write loading and saving.
- Where files go:
  - A component's folder becomes its name prefix (`stacks/PrRow.vue` is `<StacksPrRow>`), so shared pieces sit at the top level.
  - `components/` holds only `.vue` files and the helpers private to one folder.
  - Anything shared goes in `app/lib/` (not `app/utils/`, which Nuxt auto-imports), composables in `app/composables/`.
  - Tauri is reached only through `app/platform/`.
- Templates read top to bottom:
  - Derive classes, labels and sentences in `<script>`, with no nested ternaries or `}}<template>` whitespace tricks in markup.
  - Vue drops whitespace-only text between elements when it contains a newline, so put a separator like ` · ` in its own span.
- Split a component when it holds a separable job. The child calls the composables it needs itself, instead of being handed a controller through props.
- To check the UI, `scripts/drive.sh` drives a debug build on a copy of the data. Build it with `--config '{"identifier":"dev.pabueco.codecomms.drive"}'`, so it never shares the installed app's storage.
- Using Nuxt documentation from https://nuxt.com/llms.txt
- Follow complete Nuxt guidelines from https://nuxt.com/llms-full.txt

## Avoid overengineering

- Build for today's requirements. Don't add abstractions, options, generics, layers or extension points for hypothetical future needs.
- Wait for the third occurrence before abstracting. A little duplication is cheaper than the wrong abstraction.
- No wrappers, factories, interfaces or config that have exactly one trivial use and add nothing.
- Don't pull in a dependency for something a few lines of code can do.
- Every piece of complexity has to earn its place. If you can't say what it buys, leave it out.

## Simple but adjustable

- Simple doesn't mean rigid. Avoid hard-coding things that are clearly expected to vary, and avoid tangling unrelated concerns together. Those make later changes expensive.
- The goal is code that's easy to change, not code that anticipates every change. Clear structure and good names usually make the code easier to extend than speculative hooks do.
- When a new requirement doesn't fit the existing design, refactor the design to fit it instead of bolting it on.

## Scope

- Keep changes focused on the task. Don't refactor unrelated code along the way. Mention it instead if it's worth doing.
- Before you finish, reread the change and ask whether it could be simpler.
