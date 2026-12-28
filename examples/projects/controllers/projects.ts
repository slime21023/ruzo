import { Created, NoContent, NotFound, Ok, empty } from 'ruzo'
import Type from 'typebox'
import { Authenticated, Public, canCreate, isOwner } from '../actions.ts'
import { Message, NewProject, Project } from '../schemas.ts'

const notFound = () => NotFound({ message: 'No such project' })

export const list = Public
  .doc({ summary: 'List projects' })
  .returns({ 200: Type.Array(Project) })
  .handle(({ page = 1 }: { page?: number }, { services }) =>
    Ok([...services.projects.list(page)]))

export const show = Public
  .doc({ summary: 'Get one project' })
  .returns({ 200: Project, 404: Message })
  .handle(({ id }: { id: number }, { services }) => {
    const project = services.projects.find(id)
    return project ? Ok(project) : notFound()
  })

export const create = Authenticated
  .require(canCreate)
  .body(NewProject)
  .returns({ 201: Project })
  .handle((_, { user, body, services }) =>
    Created(services.projects.add(body.name, user.name)))

const WithProject = Authenticated.refine(({ id }: { id: number }, { services }) => {
  const project = services.projects.find(id)
  return project ? { project } : notFound()
})

export const remove = WithProject
  .require(isOwner)
  .returns({ 204: empty, 404: Message })
  .handle((_, { project, services }) => {
    services.projects.remove(project.id)
    return NoContent()
  })
