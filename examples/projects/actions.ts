import { policy } from 'ruzo'
import { createActions } from 'ruzo/typebox'
import type { Project, Services } from './services.ts'

export interface User {
  readonly name: string
}

const start = createActions<Services>()

export const Public = start.Public

/** For demonstration only: the bearer token is taken as the user's name. */
export const Authenticated = start.authenticated({
  name: 'user',
  verify({ request }): User | undefined {
    const name = /^Bearer (\w+)$/.exec(request.headers.get('authorization') ?? '')?.[1]
    return name === undefined ? undefined : { name }
  },
})

export const canCreate = policy('project.create', ({ user }: { user: User }) => user.name !== 'guest')

export const isOwner = policy(
  'project.owner',
  ({ user, project }: { user: User; project: Project }) => project.owner === user.name,
)
