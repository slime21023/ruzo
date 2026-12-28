import { DELETE, GET, POST, int } from 'ruzo'

export const routes = {
  projects: {
    list: GET('/projects', { query: { page: int } }),
    show: GET('/projects/:id', { params: { id: int } }),
    create: POST('/projects'),
    remove: DELETE('/projects/:id', { params: { id: int } }),
  },
}
