# Forms and uploads

`form` reads what an HTML form or `FormData` sends:

<<< @/code/forms/upload.ts#snippet

| Field | Value | Accepts |
| --- | --- | --- |
| `str`, `int` or your own `Param` | As in the route table | Exactly one text |
| `file({ maxBytes })` | `File` | Exactly one file |
| `files({ maxBytes, maxCount })` | `File[]` | Any number up to `maxCount`, also none |
| `optional(field)` | The value, or nothing | Also a missing or blank field |

A wrong field is answered with a 422 that names every one of them. Undeclared fields are ignored. `str` accepts blank text; write a `Param` for stricter rules.

## Format

A form with files must be sent as `multipart/form-data`, any other as `application/x-www-form-urlencoded`. The latter is the default of an HTML form. For files, set it yourself:

```html
<form method="post" enctype="multipart/form-data">
```

## Size

Files need a limit. The limit of the whole body follows from it: the sum of all files plus 1 MiB for the rest. `.body(form(…), { maxBytes })` overrides it.

The form is held in memory, which suits files of a few megabytes. For larger ones send the file alone and [stream it](./streaming#large-uploads).

## Never trust a file

The client chooses the name and the type of a file freely, and Node.js and Bun do not even report the same `type`. Check the content itself before you use it, and do not use `file.name` as a path.
