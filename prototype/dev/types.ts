export type Message = { kind: 'listening'; url: string } | { kind: 'failed'; text: string }
export interface Problem { title: string; text: string; file?: string; line?: number; column?: number }
