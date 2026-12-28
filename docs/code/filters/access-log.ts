import { accessLog } from 'ruzo/filters'

declare const logger: { info(entry: object): void }

// #region snippet
accessLog({ write: (entry) => logger.info(entry) })
// #endregion snippet
