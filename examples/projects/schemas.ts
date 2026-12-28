import Type from 'typebox'

/** ISO text on the network, a Date in actions. */
const Instant = Type.Codec(Type.String({ format: 'date-time' }))
  .Decode((text) => new Date(text))
  .Encode((date) => date.toISOString())

export const Project = Type.Object({
  id: Type.Integer(),
  name: Type.String(),
  owner: Type.String(),
  createdAt: Instant,
}, { $id: 'Project' })

export const NewProject = Type.Object({ name: Type.String({ minLength: 1, maxLength: 100 }) }, { $id: 'NewProject' })

export const Message = Type.Object({ message: Type.String() }, { $id: 'Message' })
