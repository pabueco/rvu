# Contributing

Bug reports and pull requests are welcome.

## Reporting a bug

Open an issue with your macOS version, the app's version (**CodeComms > About
CodeComms**), what you did, and what you expected to happen. If it's about a specific
thread or PR, say what kind it is (a code thread, a review, a stacked PR, and so on).
Don't paste anything from a private repo you can't share.

## Making a change

For anything larger than a small fix, open an issue first so we can agree on the
approach before you spend time on it.

The [Development](README.md#development) section of the README covers setup. Before
you open a PR, run:

```sh
pnpm check
```

It runs formatting, linting, type checks and both test suites. CI runs the same
command, so a PR that passes it locally should pass there too.

A few things to know:

- `docs/ARCHITECTURE.md` describes the layers and which way their dependencies point.
  ESLint enforces the boundaries, so `pnpm lint` tells you when an import crosses one.
- `docs/SPEC.md` describes how the app behaves. Update it in the same PR when you
  change behavior.
- `docs/TESTING.md` covers the unit tests and the end-to-end suite against GitHub.
- Keep a PR to one change. Unrelated cleanups go in a PR of their own.
