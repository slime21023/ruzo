import { DELETE, GET, POST, int } from 'ruzo'

export const routes = {
  projects: {
    list: GET('/projects', { page: int }),
    show: GET('/projects/:id', { id: int }),
    create: POST('/projects'),
    remove: DELETE('/projects/:id', { id: int }),
  },
}
