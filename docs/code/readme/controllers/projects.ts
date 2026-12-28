// controllers/projects.ts
import { NotFound, Ok } from 'ruzo'
import { Public } from '../actions.ts'
import { Message, Project } from '../schemas.ts'

export const show = Public
  .params<{ id: number }>()
  .returns({ 200: Project, 404: Message })
  .handle(({ params, services }) => {
    const project = services.projects.find(params.id)
    return project ? Ok(project) : NotFound({ message: 'No such project' })
  })
