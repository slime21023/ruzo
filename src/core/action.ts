import { jsonReader, jsonWriter } from './media.ts'
import type { BodyReader, ReplyWriter } from './media.ts'
import type { Policy } from './policy.ts'
import { readBody } from './read-body.ts'
import { Refusal } from './refusal.ts'
import { isResult } from './result.ts'
import type { Result } from './result.ts'
import type { Kit, SchemaKit, SchemaType } from './schema-kit.ts'

const DEFAULT_MAX_BODY_BYTES = 1024 * 1024

/** Words for people. They appear in OpenAPI and never affect behaviour. */
export interface Doc {
  readonly summary?: string
  readonly description?: string
  readonly deprecated?: boolean
}

export interface ActionInput<S> {
  readonly request: Request
  readonly services: S
  /** Applies when the action sets no limit of its own. */
  readonly maxBodyBytes?: number | undefined
}

/** A unit of work: parameters and services in, a declared Result out. It does not know its URL. */
export interface Action<in P, in S> {
  /** `public`, or the name given to `authenticated`. */
  readonly access: string
  readonly policies: readonly string[]
  readonly doc: Doc
  readonly body: BodyReader<unknown> | undefined
  // Each status takes its own value type, so a mixed record can only be described with `any`.
  readonly returns: Readonly<Record<number, ReplyWriter<any>>>
  run(params: P, input: ActionInput<S>): Promise<Result | Refusal>
}

type BodyValue<K extends SchemaKit, X> = X extends BodyReader<infer T> ? T : SchemaType<K, X, 'bodyValue'>
type ReplyValue<K extends SchemaKit, X> = X extends ReplyWriter<infer T> ? T : SchemaType<K, X, 'replyValue'>

/** Every Result that a `returns` declaration permits. */
type Declared<K extends SchemaKit, R> = {
  [S in keyof R & number]: Result<S, ReplyValue<K, R[S]>>
}[keyof R & number]

type ReturnsMap<K extends SchemaKit> = Readonly<Record<number, K['allowed'] | ReplyWriter<any>>>
type Flatten<T> = { [K in keyof T]: T[K] } & {}

/**
 * Composes steps into an Action. Steps run in the order written.
 *
 * K: schema library, P: parameters, S: services, C: context so far, E: results that earlier steps can answer with.
 */
export interface Steps<K extends SchemaKit, P, S, C, E> {
  /** States the parameters the action needs, for example `params<{ id: number }>()`. The route must provide them. */
  params<N extends object>(): Steps<K, P & N, S, Omit<C, 'params'> & { readonly params: Flatten<P & N> }, E>
  /** Loads something. Returns values to add to the context, or a Result to stop. */
  load<Y extends object>(
    load: (context: C) => Y | Promise<Y>,
  ): {} extends Y
    ? 'load() must add a value; use check() instead'
    : Steps<K, P, S, C & Exclude<Y, Result>, E | Extract<Y, Result>>
  /** Decides whether to continue. Returns undefined to go on, or a Result to stop. */
  check<Y extends Result | undefined>(
    decide: (context: C) => Y | Promise<Y>,
  ): Steps<K, P, S, C, E | Extract<Y, Result>>
  /** Answers 403 unless the policy allows the request. */
  authorize(policy: Policy<C>): Steps<K, P, S, C, E>
  /** Reads and checks the body. Put it after authentication, so strangers cannot make the server parse uploads. */
  body<X extends K['allowed'] | BodyReader<unknown>>(
    schema: X,
    options?: { readonly maxBytes?: number },
  ): Steps<K, P, S, C & { readonly body: BodyValue<K, X> }, E>
  doc(doc: Doc): Steps<K, P, S, C, E>
  /** Declares every answer: a schema, `json` or `empty` for each status. */
  returns<const R extends ReturnsMap<K>>(returns: R): [E] extends [Declared<K, R>]
    ? DeclaredSteps<P, S, C, Declared<K, R>>
    : 'an earlier step answers with a status or body that returns() does not declare'
}

/** An action whose answers are declared and that lacks only its handler. A: the results it may answer with. */
export interface DeclaredSteps<P, S, C, A> {
  handle(handler: (context: C) => A | Promise<A>): Action<P, S>
}

// The builder is typed by Steps; inside, steps of every type share one list.
type Step = (context: any) => unknown

interface Plan {
  readonly kit: Kit<SchemaKit>
  readonly access: string
  readonly steps: readonly Step[]
  readonly policies: readonly string[]
  readonly doc: Doc
  readonly body: BodyReader<unknown> | undefined
}

const hasMethod = (value: unknown, name: string): boolean =>
  typeof value === 'object' && value !== null && typeof Reflect.get(value, name) === 'function'

const isReader = (value: unknown): value is BodyReader<unknown> => hasMethod(value, 'read')
const isWriter = (value: unknown): value is ReplyWriter<unknown> => hasMethod(value, 'write')

function assertAccepted(kit: Kit<SchemaKit>, schema: unknown): void {
  if (!kit.accepts(schema)) throw new TypeError('The schema does not belong to the schema library these actions use')
}

function toReader(kit: Kit<SchemaKit>, schema: unknown): BodyReader<unknown> {
  if (isReader(schema)) return schema
  assertAccepted(kit, schema)
  return jsonReader(kit.body(schema))
}

function toWriter(kit: Kit<SchemaKit>, schema: unknown): ReplyWriter<unknown> {
  if (isWriter(schema)) return schema
  assertAccepted(kit, schema)
  return jsonWriter(kit.reply(schema))
}

async function runPlan(plan: Plan, handler: Step, params: unknown, input: ActionInput<unknown>): Promise<Result | Refusal> {
  let context: object = { ...input, params }
  for (const step of plan.steps) {
    const outcome = await step(context)
    if (outcome instanceof Refusal || isResult(outcome)) return outcome
    if (outcome === undefined) continue
    // Fail closed: a check that answers with something else must not count as a yes.
    if (typeof outcome !== 'object' || outcome === null) throw new TypeError('A step returned neither values nor a Result')
    context = { ...context, ...outcome }
  }
  const result = await handler(context)
  if (!isResult(result)) throw new TypeError('The handler did not return a Result')
  return result
}

function buildSteps(plan: Plan): unknown {
  const add = (step: Step, changes: Partial<Plan> = {}) =>
    buildSteps({ ...plan, ...changes, steps: [...plan.steps, step] })

  return {
    // Only the types change: the route has already read and checked the values.
    params: () => buildSteps(plan),
    load: (load: Step) => add(load),
    check: (decide: Step) => add(async (context) => {
      const outcome = await decide(context)
      if (outcome === undefined || isResult(outcome)) return outcome
      throw new TypeError('check() must return undefined or a Result')
    }),
    authorize: (rule: Policy<unknown>) => add(
      async (context) => await rule.allows(context) === true ? undefined : new Refusal(403),
      { policies: [...plan.policies, rule.name] },
    ),
    body(schema: unknown, options: { readonly maxBytes?: number } = {}) {
      if (plan.body) throw new TypeError('An action reads its body once; body() was called twice')
      const reader = toReader(plan.kit, schema)
      return add(
        (context: ActionInput<unknown>) =>
          readBody(reader, context.request, options.maxBytes ?? context.maxBodyBytes ?? DEFAULT_MAX_BODY_BYTES),
        { body: reader },
      )
    },
    doc: (doc: Doc) => buildSteps({ ...plan, doc }),
    returns(declared: Readonly<Record<string, unknown>>) {
      const returns = Object.fromEntries(
        Object.entries(declared).map(([status, schema]) => [status, toWriter(plan.kit, schema)]),
      )
      return {
        handle: (handler: Step): Action<unknown, unknown> => ({
          access: plan.access,
          policies: plan.policies,
          doc: plan.doc,
          body: plan.body,
          returns,
          run: (params, input) => runPlan(plan, handler, params, input),
        }),
      }
    },
  }
}

/** The context every action starts with. */
interface BaseContext<S> {
  readonly params: {}
  readonly request: Request
  readonly services: S
}

export interface AuthenticatedOptions<S, U extends {}> {
  /** Names this way of signing in, in `ruzo routes` and as the OpenAPI security scheme. */
  readonly name: string
  /** Returns the user, or undefined to answer 401. */
  readonly verify: (context: Pick<BaseContext<S>, 'request' | 'services'>) => U | undefined | Promise<U | undefined>
}

/** The starting points of every action, bound to the services the application provides. */
export interface Actions<K extends SchemaKit, S> {
  readonly Public: Steps<K, {}, S, BaseContext<S>, never>
  /** Answers 401 when `verify` returns undefined; otherwise its value becomes `user`. */
  authenticated<U extends {}>(options: AuthenticatedOptions<S, U>): SignedInSteps<K, S, U>
}

type SignedInSteps<K extends SchemaKit, S, U> =
  Steps<K, {}, S, BaseContext<S> & { readonly user: U }, never>

/** Schema-library entry points call this to publish a `createActions` bound to their kit. */
export const actionsFor = <K extends SchemaKit>(kit: Kit<K>) => <S>(): Actions<K, S> => {
  const start = (access: string, steps: readonly Step[]) =>
    buildSteps({ kit, access, steps, policies: [], doc: {}, body: undefined })

  return {
    Public: start('public', []) as Actions<K, S>['Public'],
    authenticated<U extends {}>({ name, verify }: AuthenticatedOptions<S, U>) {
      if (name === 'public') throw new TypeError('"public" is reserved for actions without authentication')
      const authenticate = async ({ request, services }: ActionInput<S>) => {
        const user = await verify({ request, services })
        return user === undefined || user === null ? new Refusal(401) : { user }
      }
      return start(name, [authenticate]) as SignedInSteps<K, S, U>
    },
  }
}
