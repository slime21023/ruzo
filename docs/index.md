---
layout: home
hero:
  name: Ruzo
  text: HTTP APIs in the style of Play
  tagline: A central route table, controllers that are plain ES modules, and actions that declare what they accept and answer.
  actions:
    - theme: brand
      text: Get started
      link: /guide/getting-started
    - theme: alt
      text: Concepts
      link: /guide/concepts
features:
  - title: One place for every URL
    details: The route table lists methods, paths and typed parameters. A controller that does not fit it is a compile error.
  - title: Actions declare their answers
    details: Bodies are checked on the way in and answers on the way out. Undeclared fields never leave the server.
  - title: OpenAPI without extra work
    details: The CLI writes the document from the same declarations. Your configuration decides whether to serve it.
  - title: Node.js and Bun
    details: The core uses only web-standard APIs. The same tests run on both runtimes.
---
