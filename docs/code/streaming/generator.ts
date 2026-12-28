interface Updates extends AsyncIterable<{ readonly step: number }> { close(): void }
declare function subscribe(id: number): Updates

// #region snippet
async function* watch(id: number, signal: AbortSignal) {
  const updates = subscribe(id)
  signal.addEventListener('abort', () => updates.close())
  try {
    for await (const progress of updates) yield { data: progress, id: String(progress.step) }
  } finally {
    updates.close()
  }
}
// #endregion snippet

export { watch }
