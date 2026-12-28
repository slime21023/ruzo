// #region snippet
import { html } from 'ruzo/web'

const notesPage = (notes: readonly string[]) => html`<!doctype html>
  <title>Notes</title>
  <ul>${notes.map((note) => html`<li>${note}</li>`)}</ul>`
// #endregion snippet

export { notesPage }
