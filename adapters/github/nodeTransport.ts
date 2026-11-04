import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import type { Transport } from './transport'

/** For scripts and end-to-end tests, which run outside Tauri. */
export async function createNodeTransport(): Promise<Transport> {
  const { stdout } = await promisify(execFile)('gh', ['auth', 'token', '--hostname', 'github.com'])
  const token = stdout.trim()

  return {
    async request(req) {
      const response = await fetch(`https://api.github.com${req.path}`, {
        method: req.method,
        headers: {
          'Authorization': `Bearer ${token}`,
          'Accept': 'application/vnd.github+json',
          'User-Agent': 'CodeComms',
          'X-GitHub-Api-Version': '2022-11-28',
          ...req.headers,
        },
        body: req.body,
      })
      return {
        status: response.status,
        headers: Object.fromEntries(response.headers),
        body: await response.text(),
      }
    },
    async upload(query, bytes) {
      const response = await fetch(`https://uploads.github.com/user-attachments/assets?${query}`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${token}`,
          'Accept': 'application/vnd.github+json',
          'Content-Type': 'application/octet-stream',
          'User-Agent': 'CodeComms',
        },
        body: bytes as Uint8Array<ArrayBuffer>,
      })
      return {
        status: response.status,
        headers: Object.fromEntries(response.headers),
        body: await response.text(),
      }
    },
  }
}
