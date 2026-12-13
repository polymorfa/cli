import {resolveApiHosts, type ApiHosts} from '../../src/context/hosts.js'

export const DEFAULT_HOSTS: ApiHosts = resolveApiHosts({env: {}})

/** One origin for both services, as POLYMORFA_BASE_URL sets. */
export function oneOrigin(baseUrl: string): ApiHosts {
  return resolveApiHosts({env: {POLYMORFA_BASE_URL: baseUrl}})
}
