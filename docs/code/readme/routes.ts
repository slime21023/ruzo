// routes.ts
import { GET, int } from 'ruzo'

export const routes = {
  projects: {
    show: GET('/projects/:id', { params: { id: int } }),
  },
}
