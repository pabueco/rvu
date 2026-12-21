# <img src="src-tauri/icons/128x128@2x.png" width="48" align="absmiddle" alt=""> rvu

rvu is a macOS app for reviewing GitHub pull requests.

![The inbox, with a code thread open and a reply being written](docs/images/inbox.png)

## Install

Install the GitHub CLI and sign in.

```sh
brew install gh
gh auth login
```

Download the `.dmg` from the [latest release](https://github.com/pabueco/rvu/releases/latest), open it, and drag **rvu** into **Applications**. Release builds are for Apple Silicon. On Intel Macs, [build from source](#development).

Release builds aren't notarized. If macOS blocks the app on first launch, run this, or choose **Open Anyway** in **System Settings > Privacy & Security**:

```sh
xattr -dr com.apple.quarantine /Applications/rvu.app
```

Updates don't need this step again.

## Features

### [Inbox](docs/GUIDE.md#inbox-and-thread-states)

- **One inbox for all your repos.** See which threads need a reply from you and which PRs need your review.
  - Hover over a thread's badge to see why it's in your inbox.
  - Press `d` to mark a thread done. It shows up again when someone replies.
  - **Waiting** lists threads where someone else needs to reply.
  - Your approved PRs show up when they're ready to merge, or when checks or conflicts need you.
- **Threads that are easy to read.** A thread opens at the first unread message.
  - Markers show pushes between comments, and whether a push changed the code under the comment.
  - Hover over a GitHub link to see the PR, comment, or code it points to.
  - Zoom into images, play videos in place, and copy code blocks.

### [Replying and reviewing](docs/GUIDE.md#replying-and-reviewing)

- **A Markdown editor with a live preview.** Mention people, insert code suggestions, and paste images and videos.
  - Drafts save as you type and survive a restart.
  - On your own PR, write replies now and send them after your next push.
- **Reviews.** Comment on lines, collect comments in a pending review, then approve or request changes.
  - Pending reviews are stored on GitHub, so you can switch between rvu and the browser.

### [Pull requests](docs/GUIDE.md#managing-pull-requests)

- **The PR at a glance.** See who reviewed, which checks fail, and whether there are conflicts.
  - Open a failing check to see the failed GitHub Actions steps.
  - Edit the title and description, labels, reviewers, and draft status.
  - Ask a past reviewer to review again.
  - Linear links and links from bots collect above the conversation.
- **[See what changed since you looked.](docs/GUIDE.md#what-changed-since)** Show only the comments and code changes since your last visit, a review, or a single push.
  - Rebases and restacks don't count as new code.

### [Files and diffs](docs/GUIDE.md#files)

- **Diffs with the comments on their lines.** Comment on a line, a range, or a whole file, and reply in place.
  - Compare the PR on GitHub with your local branch, unpushed commits included.
  - Marking a file seen syncs with GitHub's **Viewed** checkbox.
  - Files that changed since you saw them are marked. Lockfiles and generated files start folded.
  - Show the whole file, or expand hidden lines without losing your place.
- **[Search the PR.](docs/GUIDE.md#search)** Search the files, the conversation, and agents' notes of a PR or a whole stack.

![A file's diff on a stack, with a comment on its line](docs/images/files.png)

### [Stacks and the Overview](docs/GUIDE.md#stacks-and-the-overview)

- **Stacked PRs.** rvu groups PRs that build on each other, whether you made the stack by hand or with Graphite.
  - Each stack gets a page with its PRs, all their threads, and one diff for the whole stack.
  - See which PRs are ready to merge, which are blocked, and who needs to act.
  - Request reviews or add and remove labels on several PRs in the same repo at once.
  - Name stacks yourself, or have [apfel](https://apfel.franzai.com), a model on your Mac, name them from their PR titles.
- **The Overview.** All your stacks and PRs, grouped into **Your move**, **Ready to merge**, **Waiting on others**, and **Drafts**.
  - Bars on each row show the state of review, checks, and merging.
  - Sort by how long each one has been waiting.

![The Overview, with stacks and PRs grouped by whose move it is](docs/images/overview.png)

### [Agents](docs/GUIDE.md#agents)

- **Agents report on your PRs.** Use Claude Code, Codex, or another CLI agent. Its report has items you answer one by one with **Agree**, **Done**, or **Dismiss**.
  - Items about specific lines also show in the diff.
  - Turn an item into a draft comment, which you send yourself.
  - Ask an agent about a thread or a few lines, and use its answer in a reply.
- **[Inspect.](docs/GUIDE.md#inspect)** One agent maps what the PR does and looks for problems. A second agent checks every point.
  - When the second agent disagrees, both sides show, and you decide.

![The Agent tab, with an agent's report and its items](docs/images/agent.png)

### [Actions and terminals](docs/GUIDE.md#pr-actions)

- **Your own actions on a PR.** Save prompts for an agent, or shell commands, and run them on any PR.
  - They run in the folder the PR is checked out in. If it isn't checked out, rvu asks how to check it out first.
  - Pick which comments and agent items the prompt gets.
  - Runs keep going when you close the window.
- **A terminal in the PR's checkout.** Press `o s` to open a shell there.
  - `Cmd`-click a link or file path in a terminal to open it.

### [Documents](docs/GUIDE.md#documents)

- **Comment on an agent's plan.** Open a local Markdown file, such as a plan or spec, and comment on any words in it.
  - **Copy for agent** copies your comments for the agent to work through.
  - After the agent revises the file, see what changed since you sent the comments.

![A plan in Documents, with comments beside it and changes since the last round](docs/images/documents.png)

### [Activity](docs/GUIDE.md#activity)

- **What happened on your PRs, day by day.** Comments with their text, reviews, pushes, and merges.
  - A line marks where you stopped reading last time.
  - Filter by repo, person, or kind, or follow a single PR or stack.

### [Worktrees](docs/GUIDE.md#worktrees)

- **Every checkout of your repos.** See which PR each one has, uncommitted changes, and commits not yet pushed or pulled.
  - Check a PR out in your main checkout or in a new worktree.
  - Worktrees of merged PRs are marked free to reuse.
  - Open them in VS Code, Cursor, Zed, or your own editor command.

### [Keyboard and menu bar](docs/GUIDE.md#keyboard)

- **Keyboard shortcuts.** Two-key shortcuts start with a letter for what they do: `g` to go, `r` to reply, `c` to copy. Press `?` for the list.
  - `Cmd+K` finds PRs, people, and commands. You can paste a PR link.
  - `Cmd+F` finds text in the window, including code in diffs.
- **[Menu bar and notifications.](docs/GUIDE.md#menu-bar-and-notifications)** Read and clear your inbox from the menu bar.
  - Get notified about new threads, review requests, finished runs, and agent answers.

## Getting started

1. Choose **File > Add Repo…** (`Cmd+N`), add a GitHub repo, and pick its local checkout.
2. Open **Inbox** for threads that need you, or the **Overview** for all your PRs and stacks.
3. Press `?` for keyboard shortcuts and `Cmd+,` for Settings.
4. To have agents review PRs, set one up in **Settings > Agents**.

## Privacy

rvu talks to GitHub directly with your `gh` login. The token stays in memory. Everything rvu keeps, such as cached PRs, drafts, and settings, stays in a database on your Mac. See [Data storage](docs/GUIDE.md#data-storage).

## Development

Install the Xcode Command Line Tools and sign in with `gh`. Use [mise](https://mise.jdx.dev) to install the versions of Rust, Node.js, and pnpm pinned in `mise.toml`, or install them yourself.

```sh
mise install
pnpm install
pnpm dev
```

`pnpm build` builds the app at `src-tauri/target/release/bundle/macos/rvu.app`.

| Command | What it runs |
| --- | --- |
| `pnpm check` | Formatting, linting, type checks, and unit tests |
| `pnpm format:check` | Prettier and rustfmt |
| `pnpm lint` | ESLint |
| `pnpm lint:rust` | Clippy |
| `pnpm typecheck` | TypeScript type checks |
| `pnpm test` | TypeScript unit tests |
| `pnpm test:rust` | Rust tests |
| `pnpm test:e2e` | End-to-end tests against GitHub |
| `pnpm readme:images` | The screenshots in `docs/images/`, from Storybook stories |

CI runs `pnpm check` on Linux for pull requests and pushes to `main`. The desktop app runs on macOS.

The UI uses Nuxt and Vue in `app/`. The TypeScript logic lives in `core/`, integrations in `adapters/`, and the Tauri backend in `src-tauri/`.

## Documentation

- [Guide](docs/GUIDE.md)
- [App behavior](docs/SPEC.md)
- [Architecture](docs/ARCHITECTURE.md)
- [Testing](docs/TESTING.md)
- [Releasing](docs/RELEASING.md)
- [Contributing](CONTRIBUTING.md)

## License

[MIT](LICENSE)
