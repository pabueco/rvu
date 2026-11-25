import type { HostError } from '../../core/sync/interfaces'
import { GitHubAdapter } from './adapter'
import type { Transport, TransportRequest, TransportResponse } from './transport'

export function adapterWith(handler: (request: TransportRequest) => Partial<TransportResponse>) {
  const requests: TransportRequest[] = []
  const transport: Transport = {
    request: async request => {
      requests.push(request)
      return { status: 200, headers: {}, body: '{}', ...handler(request) }
    },
    upload: async () => {
      throw new Error('unexpected upload')
    },
  }
  return { adapter: new GitHubAdapter(transport), requests }
}

export const statusOf = async (call: Promise<unknown>) => {
  try {
    await call
    return null
  } catch (error) {
    return error as HostError
  }
}
