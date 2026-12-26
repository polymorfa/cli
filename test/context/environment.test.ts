import {describe, expect, test, vi} from 'vitest'
import type {ProjectWithStats} from '@polymorfa/sdk'

import type {CredentialStore} from '../../src/config/credentials.js'
import type {ProfileConfig} from '../../src/config/profiles.js'
import {
  resolveDeveloperEnvironment,
  resolveListenerEnvironment,
  resolveCommandEnvironment,
  resolveEnvironment,
} from '../../src/context/environment.js'
import {projectTokenConnectionRead} from '../../src/services/platform-management.js'
import {DEFAULT_HOSTS, oneOrigin} from '../helpers/hosts.js'

describe('resolveEnvironment', () => {
  test('resolves an exact-project listener token without treating it as a browser token', async () => {
    await expect(
      resolveListenerEnvironment({
        env: {
          POLYMORFA_BASE_URL: 'http://127.0.0.1:4567',
          POLYMORFA_PROJECT_TOKEN: 'pmfa_pt_AAECAwQFBgcICQoLDA0ODxAREhM73f-k',
        },
        apiVersion: '2026-09-01',
        project: PROJECT,
        timeoutMs: 4321,
      }),
    ).resolves.toMatchObject({
      apiVersion: '2026-09-01',
      hosts: oneOrigin('http://127.0.0.1:4567'),
      credential: 'pmfa_pt_AAECAwQFBgcICQoLDA0ODxAREhM73f-k',
      principalType: 'project_token',
      projectId: PROJECT,
      timeoutMs: 4321,
    })
  })

  test('rejects ambiguous durable listener credentials', async () => {
    await expect(
      resolveListenerEnvironment({
        env: {
          POLYMORFA_API_KEY: 'pmfa_AwQFBgcICQoLDA0ODxAREhMUFRYcof0T',
          POLYMORFA_PROJECT_TOKEN: 'pmfa_pt',
        },
        project: 'project_1',
      }),
    ).rejects.toThrow('ambiguous')
  })

  test('resolves explicit project ownership from a project-token profile', async () => {
    const profile: ProfileConfig = {
      activeProfile: 'project',
      profiles: {
        project: {
          credential: {
            account: 'profile:project:projectToken',
            kind: 'projectToken',
          },
          owner: 'project',
          project: PROJECT,
        },
      },
      version: 2,
    }

    await expect(
      resolveDeveloperEnvironment(
        {env: {}, profile: 'project'},
        {load: () => Promise.resolve(profile), save: () => Promise.resolve()},
        fakeCredentials('pmfa_pt_AAECAwQFBgcICQoLDA0ODxAREhM73f-k'),
      ),
    ).resolves.toMatchObject({
      context: {
        owner: 'project',
        principalType: 'project_token',
        profile: 'project',
        projectId: PROJECT,
      },
      credential: 'pmfa_pt_AAECAwQFBgcICQoLDA0ODxAREhM73f-k',
    })
  })

  test('uses an explicit developer profile without evaluating ambient credentials', async () => {
    await expect(
      resolveDeveloperEnvironment(
        {
          env: {
            POLYMORFA_API_KEY: 'ambient_key',
            POLYMORFA_CLIENT_TOKEN: 'ambient_client',
          },
          owner: 'team',
          profile: 'work',
        },
        fakeProfiles(),
        fakeCredentials('pmfa_AQIDBAUGBwgJCgsMDQ4PEBESExRXid_4'),
      ),
    ).resolves.toMatchObject({
      context: {owner: 'team', profile: 'work'},
      credential: 'pmfa_AQIDBAUGBwgJCgsMDQ4PEBESExRXid_4',
    })
  })

  test('uses an explicit listener profile without evaluating ambient credentials', async () => {
    const profile: ProfileConfig = {
      profiles: {
        project: {
          credential: {
            account: 'profile:project:projectToken',
            kind: 'projectToken',
          },
          owner: 'project',
          project: '11111111-1111-4111-8111-111111111111',
        },
      },
      version: 2,
    }
    await expect(
      resolveListenerEnvironment(
        {
          env: {
            POLYMORFA_API_KEY: 'ambient_key',
            POLYMORFA_CLIENT_TOKEN: 'ambient_client',
          },
          profile: 'project',
        },
        {load: () => Promise.resolve(profile), save: () => Promise.resolve()},
        fakeCredentials('pmfa_pt_AAECAwQFBgcICQoLDA0ODxAREhM73f-k'),
      ),
    ).resolves.toMatchObject({
      credential: 'pmfa_pt_AAECAwQFBgcICQoLDA0ODxAREhM73f-k',
      profile: 'project',
      projectId: '11111111-1111-4111-8111-111111111111',
    })
  })

  test('names the Connection read that works when a Platform command refuses a project-token profile', async () => {
    const config: ProfileConfig = {
      activeProfile: 'project',
      profiles: {
        project: {
          credential: {
            account: 'profile:project:projectToken',
            kind: 'projectToken',
          },
          owner: 'project',
          project: '11111111-1111-4111-8111-111111111111',
          region: 'br',
        },
      },
      version: 2,
    }
    const repository = {
      load: () => Promise.resolve(config),
      save: () => Promise.resolve(),
    }
    const credentials = fakeCredentials(
      'pmfa_pt_AAECAwQFBgcICQoLDA0ODxAREhM73f-k',
    )
    await expect(
      resolveCommandEnvironment(
        {
          env: {},
          projectTokenAlternative: projectTokenConnectionRead,
          surface: 'platform',
        },
        repository,
        credentials,
      ),
    ).rejects.toThrow(
      "requires a team API key. To list this project's Connections with this profile, run: polymorfa api /platform/connections --surface messaging --region br",
    )
    await expect(
      resolveCommandEnvironment(
        {
          env: {},
          profile: 'project',
          projectTokenAlternative: projectTokenConnectionRead,
          region: 'eu',
          surface: 'platform',
        },
        repository,
        credentials,
      ),
    ).rejects.toThrow('--region eu --profile project')
    await expect(
      resolveCommandEnvironment(
        {env: {}, surface: 'platform'},
        repository,
        credentials,
      ),
    ).rejects.toThrow(/requires a team API key\.$/)
  })

  test('prefers an environment API key over the active listener profile', async () => {
    const credentials = fakeCredentials('pmfa_AQIDBAUGBwgJCgsMDQ4PEBESExRXid_4')

    await expect(
      resolveListenerEnvironment(
        {
          env: {
            POLYMORFA_API_KEY: 'pmfa_AgMEBQYHCAkKCwwNDg8QERITFBXd5SUP',
          },
          project: '11111111-1111-4111-8111-111111111111',
        },
        fakeProfiles(),
        credentials,
      ),
    ).resolves.toMatchObject({
      credential: 'pmfa_AgMEBQYHCAkKCwwNDg8QERITFBXd5SUP',
      principalType: 'team_key',
    })
    expect(credentials.get).not.toHaveBeenCalled()
  })

  test('resolves a team project slug to its canonical UUID', async () => {
    const lookup = vi.fn(() => Promise.resolve([fakeProject('checkout')]))

    await expect(
      resolveListenerEnvironment(
        {
          env: {
            POLYMORFA_API_KEY: 'pmfa_AwQFBgcICQoLDA0ODxAREhMUFRYcof0T',
          },
          project: 'checkout',
        },
        fakeProfiles(),
        fakeCredentials('unused'),
        lookup,
      ),
    ).resolves.toMatchObject({
      principalType: 'team_key',
      projectId: PROJECT,
    })
    expect(lookup).toHaveBeenCalledOnce()
  })

  test('shares canonical slug resolution with developer commands', async () => {
    await expect(
      resolveDeveloperEnvironment(
        {
          env: {
            POLYMORFA_API_KEY: 'pmfa_AwQFBgcICQoLDA0ODxAREhMUFRYcof0T',
          },
          owner: 'project',
          project: 'checkout',
        },
        fakeProfiles(),
        fakeCredentials('unused'),
        () => Promise.resolve([fakeProject('checkout')]),
      ),
    ).resolves.toMatchObject({
      context: {owner: 'project', projectId: PROJECT},
    })
  })

  test.each([
    {expected: 'not found', projects: []},
    {
      expected: 'ambiguous',
      projects: [
        fakeProject('checkout'),
        fakeProject('checkout', OTHER_PROJECT),
      ],
    },
  ])('rejects a team slug that is $expected', async ({expected, projects}) => {
    await expect(
      resolveListenerEnvironment(
        {
          env: {
            POLYMORFA_API_KEY: 'pmfa_AwQFBgcICQoLDA0ODxAREhMUFRYcof0T',
          },
          project: 'checkout',
        },
        fakeProfiles(),
        fakeCredentials('unused'),
        () => Promise.resolve(projects),
      ),
    ).rejects.toThrow(expected)
  })

  test('rejects a project-token slug without attempting project discovery', async () => {
    const lookup = vi.fn(() => Promise.resolve([fakeProject('checkout')]))

    await expect(
      resolveListenerEnvironment(
        {env: {POLYMORFA_PROJECT_TOKEN: 'pmfa_pt'}, project: 'checkout'},
        fakeProfiles(),
        fakeCredentials('unused'),
        lookup,
      ),
    ).rejects.toThrow('exact project UUID')
    expect(lookup).not.toHaveBeenCalled()
  })

  test('requires an owner before developer transport and never infers it from a token', async () => {
    await expect(
      resolveDeveloperEnvironment({
        env: {
          POLYMORFA_PROJECT_TOKEN: 'pmfa_pt_AAECAwQFBgcICQoLDA0ODxAREhM73f-k',
        },
        project: PROJECT,
      }),
    ).rejects.toThrow('--owner')
  })

  test('resolves a platform server key without returning unrelated environment values', () => {
    expect(
      resolveEnvironment({
        env: {
          POLYMORFA_API_KEY: 'pmfa_AAECAwQFBgcICQoLDA0ODxAREhM73f-k',
          POLYMORFA_BASE_URL: 'http://127.0.0.1:4567',
          UNRELATED_SECRET: 'do-not-copy',
        },
        surface: 'platform',
        timeoutMs: 5000,
      }),
    ).toEqual({
      surface: 'platform',
      credential: {
        type: 'apiKey',
        value: 'pmfa_AAECAwQFBgcICQoLDA0ODxAREhM73f-k',
      },
      hosts: oneOrigin('http://127.0.0.1:4567'),
      timeoutMs: 5000,
    })
  })

  test('rejects a client token for the Platform surface', () => {
    expect(() =>
      resolveEnvironment({
        env: {POLYMORFA_CLIENT_TOKEN: 'pmfa_ct_cG1mYV9jdF9icm93c2Vy'},
        surface: 'platform',
      }),
    ).toThrow('Platform API requests require POLYMORFA_API_KEY.')
  })

  test('resolves a client token for the Messaging surface', () => {
    expect(
      resolveEnvironment({
        env: {POLYMORFA_CLIENT_TOKEN: 'pmfa_ct_cG1mYV9jdF9icm93c2Vy'},
        surface: 'messaging',
      }),
    ).toEqual({
      hosts: DEFAULT_HOSTS,
      surface: 'messaging',
      credential: {type: 'clientToken', value: 'pmfa_ct_cG1mYV9jdF9icm93c2Vy'},
    })
  })

  test('resolves a server API key for the Messaging surface', () => {
    expect(
      resolveEnvironment({
        env: {
          POLYMORFA_API_KEY: 'pmfa_AAECAwQFBgcICQoLDA0ODxAREhM73f-k',
        },
        surface: 'messaging',
      }),
    ).toEqual({
      hosts: DEFAULT_HOSTS,
      surface: 'messaging',
      credential: {
        type: 'apiKey',
        value: 'pmfa_AAECAwQFBgcICQoLDA0ODxAREhM73f-k',
      },
    })
  })

  test('rejects ambiguous Messaging credentials', () => {
    expect(() =>
      resolveEnvironment({
        env: {
          POLYMORFA_API_KEY: 'pmfa_AAECAwQFBgcICQoLDA0ODxAREhM73f-k',
          POLYMORFA_CLIENT_TOKEN: 'pmfa_ct_cG1mYV9jdF9icm93c2Vy',
        },
        surface: 'messaging',
      }),
    ).toThrow('Messaging credentials are ambiguous')
  })

  test('uses an environment project token before the active API-key profile', async () => {
    const credentials = fakeCredentials('unused')
    const loadLinkedProject = vi.fn(() =>
      Promise.reject(new Error('invalid link')),
    )
    await expect(
      resolveCommandEnvironment(
        {
          env: {POLYMORFA_PROJECT_TOKEN: PROJECT_TOKEN},
          surface: 'messaging',
          allowProjectToken: true,
          loadLinkedProject,
        },
        fakeProfiles(),
        credentials,
      ),
    ).resolves.toMatchObject({
      credential: {type: 'projectToken', value: PROJECT_TOKEN},
      source: 'environment',
    })
    expect(credentials.get).not.toHaveBeenCalled()
    expect(loadLinkedProject).not.toHaveBeenCalled()
  })

  test('loads a link only to check a project-token profile binding', async () => {
    const loadLinkedProject = vi.fn(() => Promise.resolve(OTHER_PROJECT))
    await expect(
      resolveCommandEnvironment(
        {
          env: {},
          surface: 'messaging',
          allowProjectToken: true,
          loadLinkedProject,
        },
        projectProfiles(),
        fakeCredentials(PROJECT_TOKEN),
      ),
    ).rejects.toThrow('This directory is linked to project')
    expect(loadLinkedProject).toHaveBeenCalledOnce()
  })

  test.each([
    {POLYMORFA_API_KEY: 'key', POLYMORFA_PROJECT_TOKEN: PROJECT_TOKEN},
    {POLYMORFA_CLIENT_TOKEN: 'client', POLYMORFA_PROJECT_TOKEN: PROJECT_TOKEN},
  ])('rejects ambiguous Messaging environment credentials %o', (env) => {
    expect(() =>
      resolveEnvironment({env, surface: 'messaging', allowProjectToken: true}),
    ).toThrow('ambiguous')
  })

  test.each([undefined, 'project'])(
    'resolves active or explicit project-token Messaging profile %s',
    async (profile) => {
      await expect(
        resolveCommandEnvironment(
          {
            env: profile
              ? {
                  POLYMORFA_API_KEY: 'ambient',
                  POLYMORFA_CLIENT_TOKEN: 'ambient',
                }
              : {},
            surface: 'messaging',
            allowProjectToken: true,
            profile,
            project: PROJECT,
          },
          projectProfiles(),
          fakeCredentials(PROJECT_TOKEN),
        ),
      ).resolves.toMatchObject({
        credential: {type: 'projectToken', value: PROJECT_TOKEN},
        source: 'profile',
        profile: 'project',
      })
    },
  )

  test('rejects a different project before reading the project-profile credential', async () => {
    const credentials = fakeCredentials(PROJECT_TOKEN)
    await expect(
      resolveCommandEnvironment(
        {
          env: {},
          surface: 'messaging',
          project: OTHER_PROJECT,
          allowProjectToken: true,
        },
        projectProfiles(),
        credentials,
      ),
    ).rejects.toThrow('different --project')
    expect(credentials.get).not.toHaveBeenCalled()
  })

  test('preserves the team Platform credential boundary for project profiles and environment', async () => {
    expect(() =>
      resolveEnvironment({
        env: {POLYMORFA_PROJECT_TOKEN: PROJECT_TOKEN},
        surface: 'platform',
      }),
    ).toThrow('POLYMORFA_API_KEY')
    const credentials = fakeCredentials(PROJECT_TOKEN)
    await expect(
      resolveCommandEnvironment(
        {env: {}, surface: 'platform'},
        projectProfiles(),
        credentials,
      ),
    ).rejects.toThrow('team API key')
    expect(credentials.get).not.toHaveBeenCalled()
  })

  test('names the Messaging credential boundary for a project-token profile', async () => {
    await expect(
      resolveCommandEnvironment(
        {env: {}, surface: 'messaging'},
        projectProfiles(),
        fakeCredentials(PROJECT_TOKEN),
      ),
    ).rejects.toThrow('this Messaging command requires')
  })

  test('prefers an environment credential over the active profile', async () => {
    const credentials = fakeCredentials('pmfa_AQIDBAUGBwgJCgsMDQ4PEBESExRXid_4')

    await expect(
      resolveCommandEnvironment(
        {
          env: {
            POLYMORFA_API_KEY: 'pmfa_AgMEBQYHCAkKCwwNDg8QERITFBXd5SUP',
          },
          surface: 'platform',
        },
        fakeProfiles(),
        credentials,
      ),
    ).resolves.toMatchObject({
      credential: {
        type: 'apiKey',
        value: 'pmfa_AgMEBQYHCAkKCwwNDg8QERITFBXd5SUP',
      },
      source: 'environment',
    })
    expect(credentials.get).not.toHaveBeenCalled()
  })

  test('loads the active profile when the environment has no credential', async () => {
    await expect(
      resolveCommandEnvironment(
        {env: {}, surface: 'platform'},
        fakeProfiles(),
        fakeCredentials('pmfa_AQIDBAUGBwgJCgsMDQ4PEBESExRXid_4'),
      ),
    ).resolves.toMatchObject({
      credential: {
        type: 'apiKey',
        value: 'pmfa_AQIDBAUGBwgJCgsMDQ4PEBESExRXid_4',
      },
      profile: 'work',
      source: 'profile',
    })
  })

  test('an explicit profile overrides an environment credential', async () => {
    await expect(
      resolveCommandEnvironment(
        {
          env: {
            POLYMORFA_API_KEY: 'pmfa_AgMEBQYHCAkKCwwNDg8QERITFBXd5SUP',
          },
          profile: 'work',
          surface: 'messaging',
        },
        fakeProfiles(),
        fakeCredentials('pmfa_AQIDBAUGBwgJCgsMDQ4PEBESExRXid_4'),
      ),
    ).resolves.toMatchObject({
      credential: {
        type: 'apiKey',
        value: 'pmfa_AQIDBAUGBwgJCgsMDQ4PEBESExRXid_4',
      },
      profile: 'work',
      source: 'profile',
    })
  })
})

describe('resolveDeveloperEnvironment owner inference', () => {
  const key = 'pmfa_AQIDBAUGBwgJCgsMDQ4PEBESExRXid_4'

  test('reads the whole team despite a saved project profile', async () => {
    const config: ProfileConfig = {
      activeProfile: 'scoped',
      profiles: {
        scoped: {
          credential: {account: 'profile:scoped:apiKey', kind: 'apiKey'},
          owner: 'project',
          project: PROJECT,
        },
      },
      version: 2,
    }
    const profiles = {
      load: () => Promise.resolve(config),
      save: () => Promise.resolve(),
    }

    const analytics = await resolveDeveloperEnvironment(
      {env: {}, inferOwner: true, profile: 'scoped'},
      profiles,
      fakeCredentials(key),
    )
    expect(analytics.context.owner).toBe('team')
    expect(analytics.context.projectId).toBeUndefined()

    const explicitProfileScope = await resolveDeveloperEnvironment(
      {env: {}, profile: 'scoped'},
      profiles,
      fakeCredentials(key),
    )
    expect(explicitProfileScope.context).toMatchObject({
      owner: 'project',
      projectId: PROJECT,
    })
  })

  test('reads the team with a team key and no project', async () => {
    await expect(
      resolveDeveloperEnvironment(
        {env: {POLYMORFA_API_KEY: key}, inferOwner: true},
        fakeProfiles(),
        fakeCredentials('unused'),
      ),
    ).resolves.toMatchObject({
      context: {owner: 'team', principalType: 'team_key'},
    })
  })

  test('reads one project when --project is given', async () => {
    await expect(
      resolveDeveloperEnvironment(
        {env: {}, inferOwner: true, profile: 'work', project: PROJECT},
        fakeProfiles(),
        fakeCredentials(key),
      ),
    ).resolves.toMatchObject({
      context: {owner: 'project', profile: 'work', projectId: PROJECT},
    })
  })

  test('requires --project for a project token from the environment', async () => {
    await expect(
      resolveDeveloperEnvironment(
        {
          env: {
            POLYMORFA_PROJECT_TOKEN: 'pmfa_pt_AAECAwQFBgcICQoLDA0ODxAREhM73f-k',
          },
          inferOwner: true,
        },
        fakeProfiles(),
        fakeCredentials('unused'),
      ),
    ).rejects.toThrow('explicit --project')
  })

  test('keeps an explicit --owner', async () => {
    await expect(
      resolveDeveloperEnvironment(
        {env: {POLYMORFA_API_KEY: key}, inferOwner: true, owner: 'project'},
        fakeProfiles(),
        fakeCredentials('unused'),
      ),
    ).rejects.toThrow('explicit --project')
  })
})

const PROJECT = '11111111-1111-4111-8111-111111111111'
const OTHER_PROJECT = '22222222-2222-4222-8222-222222222222'

function fakeProject(slug: string, id: string = PROJECT): ProjectWithStats {
  return {
    _creationTime: 0,
    _id: id,
    activeConnections: 0,
    defaultTier: 'free',
    icon: {type: 'emoji', value: 'x'},
    iconUrl: null,
    isActive: true,
    lastActivity: null,
    name: slug,
    teamId: '33333333-3333-4333-8333-333333333333',
    slug,
    stage: 'development',
    totalMessages: 0,
    totalConnections: 0,
  }
}

function fakeProfiles() {
  const config: ProfileConfig = {
    activeProfile: 'work',
    profiles: {
      work: {
        credential: {account: 'profile:work:apiKey', kind: 'apiKey'},
      },
    },
    version: 2,
  }
  return {
    load: () => Promise.resolve(config),
    save: () => Promise.resolve(),
  }
}

function fakeCredentials(value: string): CredentialStore {
  return {
    delete: vi.fn(() => Promise.resolve()),
    get: vi.fn(() => Promise.resolve(value)),
    set: vi.fn(() => Promise.resolve()),
  }
}

const PROJECT_TOKEN = 'pmfa_pt_AAECAwQFBgcICQoLDA0ODxAREhM73f-k'
function projectProfiles() {
  const config: ProfileConfig = {
    version: 2,
    activeProfile: 'project',
    profiles: {
      project: {
        credential: {
          kind: 'projectToken',
          account: 'profile:project:projectToken',
        },
        owner: 'project',
        project: PROJECT,
      },
    },
  }
  return {load: () => Promise.resolve(config), save: () => Promise.resolve()}
}
