/** A named yes/no rule about the caller. It never touches HTTP, so it can be tested by calling `allows`. */
export interface Policy<in C> {
  readonly name: string
  allows(context: C): boolean | Promise<boolean>
}

export const policy = <C>(name: string, allows: (context: C) => boolean | Promise<boolean>): Policy<C> => ({ name, allows })
