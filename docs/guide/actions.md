# Actions

An action is a chain of steps that ends with its answers and a handler:

<<< @/code/actions/overview.ts#snippet

Steps run in the order written. Every function you pass receives one object, the context. It starts with `params`, `services` and `request`, and each step can use what the steps before it added.

| Step | Purpose | When it fails |
| --- | --- | --- |
| `authenticated({ name, verify })` | Who is calling; adds `user` | 401 |
| `.params<T>()` | State the parameters the action needs | 400 |
| `.load(load)` | Load something and add it to the context | The Result you return |
| `.authorize(policy)` | May the caller do this | 403 |
| `.check(decide)` | Any other condition | The Result you return |
| `.body(schema, { maxBytes })` | Read and check the body; adds `body` | 413, 415 or 422 |
| `.doc({ summary })` | Words for OpenAPI | |
| `.returns(answers)` | Declare every answer | |
| `.handle(handler)` | Compute the answer; ends the chain | |

Each function has a few answers with a clear meaning. Anything else is an error, never a silent yes:

| Function | Go on | Stop |
| --- | --- | --- |
| `verify` | An object, which becomes `user` | `undefined`, answered with 401 |
| `load` | A plain object, whose names must be new | A Result |
| A policy | `true` | `false`, answered with 403 |
| `check` | `undefined` | A Result |
| `handle` | | A Result |

Put `.body()` after authentication, so that strangers cannot make the server read large uploads.

## Parameters

An action states the parameters it needs, and `createApp()` checks that its route provides them:

<<< @/code/actions/params.ts#snippet

Path and query parameters arrive together, because an action does not know its URL. Query parameters are optional. A name that the route does not have is a compile error, also when it is optional.

## Policies

A policy is a named yes/no rule. It does not touch HTTP, so you can test it by calling `isOwner.allows(…)`.

<<< @/code/actions/policy.ts#snippet

It can be used only after the steps that provide its data. Authorizing with `isOwner` before a project was loaded does not compile.

Ruzo cannot know which action should have a policy. To review them all, run `ruzo routes`:

```
METHOD  PATH           ACTION           ACCESS  POLICIES
GET     /projects/:id  projects.show    public  -
DELETE  /projects/:id  projects.remove  user    project.owner
```

## Answers

`returns()` is required. Each status has a schema, `json` for any JSON, or `empty` for no content:

<<< @/code/actions/returns.ts#snippet

| | Schema | `json` |
| --- | --- | --- |
| Checked before sending | Yes | Only that it is JSON; a forgotten `await` or a `Map` is an error |
| Undeclared fields | Removed | **Sent** |
| OpenAPI | Lists the fields | Any JSON |

Use a schema for anything that comes from a database. With `json`, a field such as `passwordHash` is sent along.

A handler that returns an undeclared status or a body that does not fit is a compile error. If it still happens at run time, the client gets a 500.

## Results and headers

`Ok`, `Created`, `Accepted`, `NoContent`, `BadRequest`, `Forbidden`, `NotFound` and `Conflict` cover common answers. `reply(status, body)` creates any other.

<<< @/code/actions/headers.ts#snippet

Extra headers are not listed in OpenAPI yet.

## Body size

Bodies are limited to 1 MiB. Change this with `maxBodyBytes` in `createApp()`, or with `maxBytes` for one action. The limit applies to `.body()`; reading `request` yourself is not limited.
