# Releasing

A release is a GitHub release tagged `vX.Y.Z`. Publishing it starts the Release
workflow (`.github/workflows/release.yml`), which builds the app on macOS for Apple
Silicon and attaches three things to the release:

- the `.dmg`, for people installing it
- the signed update archive
- `latest.json`, which installed copies read to find the update

## Steps

1. Bump `version` in `src-tauri/tauri.conf.json`.
2. Merge that to `main`.
3. Publish a GitHub release with the tag `v` plus that version, such as `v0.2.0`.

The workflow refuses to build when the tag and `tauri.conf.json` disagree. The updater
compares versions, so a build that reports a different version than its tag would be
offered over and over, or never.

Installed copies check `releases/latest/download/latest.json` every six hours, and
straight away from **CodeComms > Check for Updates…**. Development builds don't check.

## Signing

Updates are signed, and installed copies only accept an update signed with the key
whose public half is in `src-tauri/tauri.conf.json` (`plugins.updater.pubkey`).

- The private key lives outside the repo, in `~/.tauri/codecomms.key`, with its
  password in `~/.tauri/codecomms.key.password`.
- The workflow reads them from the repository secrets `TAURI_SIGNING_PRIVATE_KEY` and
  `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`.
- Only the workflow's build creates the signed update, through
  `src-tauri/tauri.release.conf.json`. That's why `pnpm build` works without the key.

Losing the key means installed copies can't update anymore. Everyone would have to
download the next version by hand, after it ships with a new public key.

The actions in the workflow are pinned to commits rather than tags, because the job
holds that key and a tag can be moved.

## Code signing

The app is only ad-hoc signed, not notarized. macOS blocks it the first time it's
opened on another Mac, until the user chooses **Open Anyway** in System Settings >
Privacy & Security. Updates install without asking again.
