import { describeValue } from './describe-value.ts'
import { jsonReader, jsonWriter } from './media.ts'
import type { BodyReader, EmptyWriter, ReplyWriter } from './media.ts'
import type { Policy } from './policy.ts'
import { assertByteLimit, readBody } from './read-body.ts'
import { Refusal } from './refusal.ts'
import { isResult } from './result.ts'
import type { Result } from './result.ts'
import { assertAccepted } from './schema-kit.ts'
import type { Kit, SchemaKit, SchemaType } from './schema-kit.ts'

const DEFAULT_MAX_BODY_BYTES = 1024 * 1024

/** For people who read the OpenAPI document. Never affects behaviour. */
export interface Doc {
  readonly summary?: string
  readonly description?: string
  readonly deprecated?: boolean
  /** Leaves the action out of the document, for example because it answers with a page. */
  readonly hidden?: boolean
}

export interface ActionInput<S> {
  readonly request: Request
  readonly services: S
  /** Applies when the action sets no limit of its own. */
  readonly maxBodyBytes?: number | undefined
}

/**
 * A unit of work: parameters and services in, a declared Result out. It does not know its URL.
 *
 * P: parameters, S: services, N: names of the parameters, which `createApp` compares with those of the route.
 * P alone would not show an optional parameter that the route never provides.
 */
export interface Action<in P, in S, out N extends PropertyKey = keyof P> {
  /** Carries the names; never set at run time. */
  readonly _names?: N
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

/** HTTP forbids content for these. */
type EmptyStatus = 204 | 205 | 304
type ReturnsMap<K extends SchemaKit> =
  & Readonly<Record<number, K['allowed'] | ReplyWriter<any>>>
  & { readonly [S in EmptyStatus]?: EmptyWriter }

/** The part of E that a `returns` declaration does not cover, as a status for the error message. */
type UndeclaredStatus<E, D> = Exclude<E, D> extends Result<infer S, any> ? S : never

/** Names that `load` must not return: those the context has, and the one `body` adds. */
type TakenNames<C, Y> = Extract<keyof Exclude<Y, Result>, keyof C | 'body'>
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
    : [TakenNames<C, Y>] extends [never]
      ? Steps<K, P, S, C & Exclude<Y, Result>, E | Extract<Y, Result>>
      : `load() cannot replace "${TakenNames<C, Y> & string}"; use another name`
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
  /** Adds to the words given before; the same field is replaced. */
  doc(doc: Doc): Steps<K, P, S, C, E>
  /** Declares every answer: a schema, `json` or `empty` for each status. */
  returns<const R extends ReturnsMap<K>>(returns: R): [E] extends [Declared<K, R>]
    ? DeclaredSteps<P, S, C, Declared<K, R>>
    : `returns() must also declare what an earlier step answers with status ${UndeclaredStatus<E, Declared<K, R>>}`
}

/** An action whose answers are declared and that lacks only its handler. A: the results it may answer with. */
export interface DeclaredSteps<P, S, C, A> {
  handle(handler: (context: C) => A | Promise<A>): Action<P, S, keyof P>
}

/** One request on its way through the steps. */
interface Run extends ActionInput<any> {
  /** Set by the `body` step. */
  isBodyExceeded?: () => boolean
}

// The builder is typed by Steps; inside, steps of every type share one list.
type Step = (context: any, run: Run) => unknown

/** What a step without values answers. A symbol, so that a forgotten return cannot be mistaken for it. */
const CONTINUE = Symbol('continue')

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

const EMPTY_STATUSES: ReadonlySet<number> = new Set<EmptyStatus>([204, 205, 304])

function toDeclaredWriter(kit: Kit<SchemaKit>, status: number, schema: unknown): ReplyWriter<unknown> {
  if (!Number.isInteger(status) || status < 200 || status > 599) throw new TypeError(`returns() cannot declare the status ${status}`)
  const writer = toWriter(kit, schema)
  const contentType = writer.describe()?.contentType
  if (contentType?.includes('*')) throw new TypeError(`An answer needs one content type, not the range ${contentType}`)
  if (EMPTY_STATUSES.has(status) && contentType !== undefined) throw new TypeError(`Status ${status} has no content; declare it as empty`)
  return writer
}

/** Class instances are refused because copying them into the context would lose their methods. */
function isPlainObject(value: unknown): value is object {
  if (typeof value !== 'object' || value === null) return false
  const prototype: unknown = Object.getPrototypeOf(value)
  return prototype === null || Object.getPrototypeOf(prototype) === null
}

function extendContext(context: object, values: unknown): object {
  if (!isPlainObject(values)) {
    throw new TypeError(`load() must return a plain object or a Result, not ${describeValue(values)}`)
  }
  const taken = Object.keys(values).find((name) => name in context)
  if (taken !== undefined) throw new TypeError(`A step cannot replace "${taken}", which the context already has`)
  return { ...context, ...values }
}

async function runSteps(plan: Plan, handler: Step, params: unknown, run: Run): Promise<Result | Refusal> {
  let context: object = { params, request: run.request, services: run.services }
  for (const step of plan.steps) {
    const outcome = await step(context, run)
    if (outcome instanceof Refusal || isResult(outcome)) return outcome
    if (outcome !== CONTINUE) context = extendContext(context, outcome)
  }
  const result = await handler(context, run)
  if (!isResult(result)) throw new TypeError(`handle() must return a Result such as Ok(), not ${describeValue(result)}`)
  return result
}

async function runPlan(plan: Plan, handler: Step, params: unknown, input: ActionInput<unknown>): Promise<Result | Refusal> {
  const run: Run = { ...input }
  try {
    return await runSteps(plan, handler, params, run)
  } catch (error) {
    if (error instanceof Refusal) return error
    // The handler was reading the body as a stream when it grew too large.
    if (run.isBodyExceeded?.()) return new Refusal(413)
    throw error
  }
}

function buildSteps(plan: Plan): unknown {
  const add = (step: Step, changes: Partial<Plan> = {}) =>
    buildSteps({ ...plan, ...changes, steps: [...plan.steps, step] })

  return {
    // Only the types change: the route has already read and checked the values.
    params: () => buildSteps(plan),
    load: (load: Step) => add(load),
    check: (decide: Step) => add(async (context, run) => {
      const outcome = await decide(context, run)
      if (outcome === undefined) return CONTINUE
      if (isResult(outcome)) return outcome
      throw new TypeError(`check() must return undefined or a Result, not ${describeValue(outcome)}`)
    }),
    authorize: (rule: Policy<unknown>) => add(
      async (context) => await rule.allows(context) === true ? CONTINUE : new Refusal(403),
      { policies: [...plan.policies, rule.name] },
    ),
    body(schema: unknown, options: { readonly maxBytes?: number } = {}) {
      if (plan.body) throw new TypeError('An action reads its body once; body() was called twice')
      assertByteLimit('maxBytes', options.maxBytes)
      const reader = toReader(plan.kit, schema)
      assertByteLimit('maxBytes of the body format', reader.maxBytes)
      return add(async (_context, run) => {
        const maxBytes = options.maxBytes ?? reader.maxBytes ?? run.maxBodyBytes ?? DEFAULT_MAX_BODY_BYTES
        const read = await readBody(reader, run.request, maxBytes)
        if (read instanceof Refusal) return read
        run.isBodyExceeded = read.isExceeded
        return { body: read.body }
      }, { body: reader })
    },
    doc: (doc: Doc) => buildSteps({ ...plan, doc: { ...plan.doc, ...doc } }),
    returns(declared: Readonly<Record<string, unknown>>) {
      const returns = Object.fromEntries(
        Object.entries(declared).map(([status, schema]) => [status, toDeclaredWriter(plan.kit, Number(status), schema)]),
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

export interface AuthenticatedOptions<S, U extends object> {
  /** Names this way of signing in, in `ruzo routes` and as the OpenAPI security scheme. */
  readonly name: string
  /** Returns the user as an object, or undefined to answer 401. */
  readonly verify: (context: Pick<BaseContext<S>, 'request' | 'services'>) => U | undefined | Promise<U | undefined>
}

/** The starting points of every action, bound to the services the application provides. */
export interface Actions<K extends SchemaKit, S> {
  readonly Public: Steps<K, {}, S, BaseContext<S>, never>
  /** Answers 401 when `verify` returns undefined; otherwise its value becomes `user`. */
  authenticated<U extends object>(options: AuthenticatedOptions<S, U>): SignedInSteps<K, S, U>
}

type SignedInSteps<K extends SchemaKit, S, U> =
  Steps<K, {}, S, BaseContext<S> & { readonly user: U }, never>

/** Schema-library entry points call this to publish a `createActions` bound to their kit. */
export const actionsFor = <K extends SchemaKit>(kit: Kit<K>) => <S>(): Actions<K, S> => {
  const start = (access: string, steps: readonly Step[]) =>
    buildSteps({ kit, access, steps, policies: [], doc: {}, body: undefined })

  return {
    Public: start('public', []) as Actions<K, S>['Public'],
    authenticated<U extends object>({ name, verify }: AuthenticatedOptions<S, U>) {
      if (name === 'public') throw new TypeError('"public" is reserved for actions without authentication')
      const authenticate = async ({ request, services }: ActionInput<S>) => {
        const user = await verify({ request, services })
        if (user === undefined || user === null) return new Refusal(401)
        // Fail closed: `false`, or an answer meant to stop the request, must not count as a signed-in user.
        if (typeof user !== 'object' || isResult(user) || user instanceof Response) {
          throw new TypeError(`verify() must return an object or undefined, not ${isResult(user) ? 'a Result' : describeValue(user)}`)
        }
        return { user }
      }
      return start(name, [authenticate]) as SignedInSteps<K, S, U>
    },
  }
}

/** Tells actions from the other exports of a controller. */
export const isAction = (value: unknown): value is Action<any, any> =>
  typeof value === 'object' && value !== null && 'run' in value && 'returns' in value && 'policies' in value
