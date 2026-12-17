# Testing

There are two suites. The unit tests run anywhere and touch nothing outside the process. They include scenario tests, which run the app's real composables against a fake world. The end-to-end tests talk to real GitHub.

## Unit tests

```sh
pnpm test         # TypeScript: core, adapters and app logic
pnpm test:watch
pnpm test:rust    # the Rust side
```

`pnpm test` picks up `core/**/*.test.ts`, `adapters/**/*.test.ts` and `app/**/*.test.ts`. It covers domain logic, sync, the adapters and app logic such as display settings. No UI is rendered and nothing goes over the network.

`pnpm check` runs these together with formatting, linting and type checks. CI runs it on Linux for every PR and every push to `main`.

`pnpm test:coverage` reports how much of `core/`, `adapters/` and `app/` the tests reach. It has no thresholds.

### Scenario tests

`tests/scenarios/*.test.ts` run in their own Vitest project, in a Nuxt environment. They pin how the app behaves through its composables: syncing, moving around, a PR's files and seen marks, drafts, action runs and checkouts, agents' reports and questions, items in the diff, PR commands, stacks, notifications, updates and worktrees. A few mount a component, such as the Run menu or the action editor.

- **The real code runs.** That means the composables, the real `SqliteStore` and the migrations. The SQLite database is in memory.
- **The outside world is faked.** GitHub is `harness/fakeGitHub.ts`, which records every write. Git output, action runs, the updater and the local model are scripted. Toasts, notifications and opened links are recorded. `harness/setup.ts` swaps the platform modules for these fakes, and each test gets its own world.
- **Only the driver knows the composables.** Scenarios go through `harness/driver.ts`, with steps named after what a person does (`openPr`, `send`, `toggleSeen`) and queries for what they see. When composables are reshaped, update the driver, not the scenarios. If `app/app.vue` changes which composables it starts, change `startApp` in the driver to match.
- **Tests are isolated and fast.** Every `boot()` loads the app as a fresh module graph, and `restart()` boots again on the same database and GitHub. Timers are fake, so `passTime(ms)` stands in for waiting.

A scenario that fails on an assertion means behavior changed. Fix the regression, or update that expectation on purpose. Scenarios pin today's behavior, even where it may be a bug.

## End-to-end tests

```sh
pnpm test:e2e
```

These live in `tests/e2e/` and never run as part of `pnpm test`. The sandbox belongs to the maintainer's account, so to run them as yourself, first point them at a repo of your own (see [Using another sandbox repo](#using-another-sandbox-repo)). They use your `gh` login, and every write goes to one private repo, `pabueco/codecomms-sandbox`. `tests/e2e/guard.ts` refuses any other target.

They cover sync, storage, replies, resolving, reviews, reactions, edits, PR state changes, uploads, stack detection and the Viewed checkbox. One account can't be "someone else", so `flow.e2e.ts` derives the same data twice: once for the account that wrote everything, and once for a colleague who sees those messages as someone else's.

### Setting up the sandbox

```sh
pnpm sandbox:seed
node scripts/sandbox-push.mjs seed/plain
```

`pnpm sandbox:seed` creates the repo if needed and seeds it with PRs, a stack with a side branch, and threads. It skips whatever already exists, so it's safe to rerun.

`scripts/sandbox-push.mjs <branch>` adds a commit to a sandbox branch so its diff changes. Run it once for `seed/plain` after seeding, because the Files test expects a pushed change. With `--restack` it force-pushes the same changes as a new commit, the way a restack does.

### Optional checks

```sh
RVU_E2E_REPO=owner/name pnpm test:e2e          # read-only checks on a real repo
RVU_AUDIT=/path/to/copy.db pnpm test:e2e audit # dump the states a database copy derives
```

The audit writes out what a copy of the app's database derives, for checking against GitHub by hand. Use a copy, not the live database.

### Using another sandbox repo

The sandbox's name and its owner's login are written out in a few places. Change all of them together:

- `tests/e2e/guard.ts`
- `scripts/sandbox-seed.mjs` and `scripts/sandbox-push.mjs`
- `tests/e2e/audit.e2e.ts` and `tests/e2e/sandbox.e2e.ts`, which also name the login
