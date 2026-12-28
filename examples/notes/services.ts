import { cookieSession } from 'ruzo/web'

export interface Note { readonly id: number; readonly owner: string; readonly text: string }
export interface User { readonly name: string }

export function createServices(secret: string) {
  const notes = new Map<number, Note>()
  let lastId = 0
  return {
    session: cookieSession<User>({ secret, maxAge: 60 * 60 * 24 }),
    notes: {
      of: (owner: string) => [...notes.values()].filter((note) => note.owner === owner),
      find: (id: number) => notes.get(id),
      add(owner: string, text: string) {
        lastId += 1
        notes.set(lastId, { id: lastId, owner, text })
      },
      remove: (id: number) => { notes.delete(id) },
    },
  }
}
export type Services = ReturnType<typeof createServices>
