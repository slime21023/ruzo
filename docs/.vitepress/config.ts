import { defineConfig } from 'vitepress'

const repository = 'https://github.com/slime21023/ruzo'

export default defineConfig({
  title: 'Ruzo',
  description: 'A Play-style HTTP API framework for Node.js and Bun.',
  // Served from GitHub Pages at https://slime21023.github.io/ruzo/.
  base: '/ruzo/',
  cleanUrls: true,
  lastUpdated: true,
  themeConfig: {
    nav: [
      { text: 'Guide', link: '/guide/getting-started', activeMatch: '/guide/' },
      { text: 'Contributing', link: `${repository}/blob/main/CONTRIBUTING.md` },
    ],
    sidebar: [
      {
        text: 'Guide',
        items: [
          { text: 'Getting started', link: '/guide/getting-started' },
          { text: 'Development', link: '/guide/development' },
          { text: 'Concepts', link: '/guide/concepts' },
          { text: 'Actions', link: '/guide/actions' },
          { text: 'Schemas', link: '/guide/schemas' },
          { text: 'Forms and uploads', link: '/guide/forms' },
          { text: 'Streaming', link: '/guide/streaming' },
          { text: 'Web pages', link: '/guide/web-pages' },
          { text: 'Filters', link: '/guide/filters' },
          { text: 'OpenAPI', link: '/guide/openapi' },
          { text: 'Runtimes', link: '/guide/runtimes' },
          { text: 'Extending', link: '/guide/extending' },
        ],
      },
    ],
    search: { provider: 'local' },
    socialLinks: [{ icon: 'github', link: repository }],
    editLink: { pattern: `${repository}/edit/main/docs/:path`, text: 'Edit this page on GitHub' },
    outline: { level: [2, 3] },
  },
})
