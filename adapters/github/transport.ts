export interface TransportRequest {
  method: 'GET' | 'POST' | 'DELETE'
  /** Path on api.github.com, starting with a slash. */
  path: string
  headers?: Record<string, string>
  body?: string
}

export interface TransportResponse {
  status: number
  /** Lowercase header names. */
  headers: Record<string, string>
  body: string
}

/** How requests reach GitHub. The Tauri one keeps the token out of the webview. */
export interface Transport {
  request(req: TransportRequest): Promise<TransportResponse>
  /** Sends a file to uploads.github.com/user-attachments/assets, with this query string. */
  upload(query: string, bytes: Uint8Array): Promise<TransportResponse>
}
