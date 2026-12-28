import { Created, NoContent, NotFound, Ok, empty } from 'ruzo'
import Type from 'typebox'
import { Authenticated, Public, canCreate, isOwner } from '../actions.ts'
import { Message, NewProject, Project } from '../schemas.ts'

const notFound = () => NotFound({ message: 'No such project' })

export const list = Public
  .doc({ summary: 'List projects' })
  .params<{ page?: number }>()
  .returns({ 200: Type.Array(Project) })
  .handle(({ params, services }) => Ok([...services.projects.list(params.page ?? 1)]))

export const show = Public
  .doc({ summary: 'Get one project' })
  .params<{ id: number }>()
  .returns({ 200: Project, 404: Message })
  .handle(({ params, services }) => {
    const project = services.projects.find(params.id)
    return project ? Ok(project) : notFound()
  })

export const create = Authenticated
  .authorize(canCreate)
  .body(NewProject)
  .returns({ 201: Project })
  .handle(({ user, body, services }) => Created(services.projects.add(body.name, user.name)))

const WithProject = Authenticated
  .params<{ id: number }>()
  .load(({ params, services }) => {
    const project = services.projects.find(params.id)
    return project ? { project } : notFound()
  })

export const remove = WithProject
  .authorize(isOwner)
  .returns({ 204: empty, 404: Message })
  .handle(({ project, services }) => {
    services.projects.remove(project.id)
    return NoContent()
  })
