import {
  Client,
  type ApiResponse,
  type ClientBase,
  type ClientOwner,
  type CursorPage,
  type RequestOptions,
  type ResponseMetadata,
} from '@polymorfa/sdk'

import type {GlobalFlags} from '../base-command.js'
import {resolveDeveloperEnvironment} from '../context/environment.js'
import {sdkHosts} from '../context/hosts.js'
import type {OutputContext} from '../output/contracts.js'

export type MetadataLike = ResponseMetadata
export type ApiResponseLike<T> = ApiResponse<T>
export type CursorPageLike<T> = CursorPage<T>

export interface DeveloperConnection {
  readonly client: ClientBase<ClientOwner>
  readonly context: OutputContext
  readonly requestOptions: RequestOptions
}

export async function createDeveloperConnection(
  flags: GlobalFlags,
  registerSecret?: (secret: string) => void,
  loadLinkedProject?: () => Promise<string | undefined>,
): Promise<DeveloperConnection> {
  const environment = await resolveDeveloperEnvironment({
    env: process.env,
    ...(loadLinkedProject === undefined ? {} : {loadLinkedProject}),
    ...(flags['api-version'] === undefined
      ? {}
      : {apiVersion: flags['api-version']}),
    ...(flags.owner === undefined ? {} : {owner: flags.owner}),
    ...(flags.profile === undefined ? {} : {profile: flags.profile}),
    ...(flags.project === undefined ? {} : {project: flags.project}),
    ...(flags.region === undefined ? {} : {region: flags.region}),
    ...(flags.timeout === undefined ? {} : {timeoutMs: flags.timeout}),
  })
  registerSecret?.(environment.credential)
  const root: ClientBase<ClientOwner> =
    environment.context.principalType === 'project_token'
      ? new Client({
          ...sdkHosts(environment.hosts),
          credential: {
            type: 'projectToken',
            value: environment.credential,
          },
          projectId: requiredProject(environment.context.projectId),
          ...(environment.apiVersion === undefined
            ? {}
            : {apiVersion: environment.apiVersion}),
          ...(environment.timeoutMs === undefined
            ? {}
            : {timeoutMs: environment.timeoutMs}),
        })
      : new Client({
          ...sdkHosts(environment.hosts),
          credential: {
            type: 'teamApiKey',
            value: environment.credential,
          },
          ...(environment.apiVersion === undefined
            ? {}
            : {apiVersion: environment.apiVersion}),
          ...(environment.timeoutMs === undefined
            ? {}
            : {timeoutMs: environment.timeoutMs}),
        })
  const client =
    environment.context.owner === 'project' && root.owner === 'team'
      ? root.project(requiredProject(environment.context.projectId))
      : root
  return {
    client,
    context: environment.context,
    requestOptions: {},
  }
}

function requiredProject(projectId: string | null | undefined): string {
  if (projectId) return projectId
  throw new Error('Project-owned commands require a project ID.')
}
