/** A named yes/no rule about the caller. It never touches HTTP, so it can be tested by calling `allows`. */
export interface Policy<in N, in C> {
  readonly name: string
  allows(context: C, params: N): boolean | Promise<boolean>
}

export const policy = <C, N = {}>(
  name: string,
  allows: (context: C, params: N) => boolean | Promise<boolean>,
): Policy<N, C> => ({ name, allows })
