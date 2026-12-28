import { expect, it } from 'vitest'
import example from '../../examples/projects/app.ts'
import { formatRoutes } from '../../src/cli/format-routes.ts'

it('lists every route with its action, access and policies', async () => {
  expect(formatRoutes(await example.operations())).toBe([
    'METHOD  PATH           ACTION           ACCESS  POLICIES',
    'GET     /projects      projects.list    public  -',
    'GET     /projects/:id  projects.show    public  -',
    'POST    /projects      projects.create  user    project.create',
    'DELETE  /projects/:id  projects.remove  user    project.owner',
  ].join('\n'))
})
