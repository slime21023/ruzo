export interface Project {
  readonly id: number
  readonly name: string
  readonly owner: string
  readonly createdAt: Date
  /** Never leaves the server: no response schema declares it. */
  readonly secret: string
}

export interface Services {
  readonly projects: {
    list(page: number): readonly Project[]
    find(id: number): Project | undefined
    add(name: string, owner: string): Project
    remove(id: number): void
  }
}

const PAGE_SIZE = 20

/** Keeps projects in memory. A real application would use a database here. */
export function createServices(initial: readonly Project[] = []): Services {
  const rows = new Map(initial.map((project) => [project.id, project]))
  let nextId = Math.max(0, ...rows.keys()) + 1
  return {
    projects: {
      list: (page) => [...rows.values()].slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE),
      find: (id) => rows.get(id),
      add(name, owner) {
        const project = { id: nextId++, name, owner, createdAt: new Date(), secret: crypto.randomUUID() }
        rows.set(project.id, project)
        return project
      },
      remove: (id) => void rows.delete(id),
    },
  }
}
