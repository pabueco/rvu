import type { Update } from '~/platform/tauri'

type DownloadEvent = Parameters<Parameters<Update['downloadAndInstall']>[0] & {}>[0]

const DOWNLOAD_BYTES = 1000
const CHUNKS = 4

/**
 * The updater as Rust has it: which version is waiting, what installing it does, and what
 * the app did to it. The platform fakes call it through `currentWorld()`, which fallow doesn't follow.
 */
export class FakeUpdater {
  /** Times the app asked whether a newer version is out. */
  checks = 0
  /** Times the app restarted itself. */
  restarts = 0
  /** Versions the app let go of without installing, which frees what Rust holds for them. */
  readonly closed: string[] = []
  /** Versions whose download ran to its end. */
  readonly downloaded: string[] = []
  private available: { version: string; installError: Error | null } | null = null
  private checkError: Error | null = null

  /** A newer version is out. Installing it fails when told to. */
  offer(version: string, { installError = null }: { installError?: Error | null } = {}) {
    this.available = { version, installError }
  }

  /** Every check from now on fails, as when offline. */
  failChecks(error: Error) {
    this.checkError = error
  }

  // fallow-ignore-next-line unused-class-member
  async check(): Promise<Update | null> {
    this.checks++
    if (this.checkError) throw this.checkError
    if (!this.available) return null
    const { version, installError } = this.available
    // Only what the app uses of an `Update`, which is a handle on a resource in Rust.
    const update = {
      version,
      close: async () => {
        this.closed.push(version)
      },
      downloadAndInstall: async (onEvent?: (event: DownloadEvent) => void) => {
        onEvent?.({ event: 'Started', data: { contentLength: DOWNLOAD_BYTES } })
        for (let i = 0; i < CHUNKS; i++) {
          onEvent?.({ event: 'Progress', data: { chunkLength: DOWNLOAD_BYTES / CHUNKS } })
        }
        if (installError) throw installError
        onEvent?.({ event: 'Finished' })
        this.downloaded.push(version)
      },
    } satisfies Pick<Update, 'version' | 'close' | 'downloadAndInstall'>
    return update as Update
  }
}
