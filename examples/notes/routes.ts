import { GET, POST, int } from 'ruzo'

export const routes = {
  notes: {
    list: GET('/'),
    create: POST('/notes'),
    remove: POST('/notes/:id/remove', { params: { id: int } }),
  },
  auth: {
    show: GET('/sign-in'),
    signIn: POST('/sign-in'),
    signOut: POST('/sign-out'),
  },
}
