// 構造化した1行のJSONで出す(docs/06-internals.md の14.1)。
// トークン、`code`、`state`、Cookie、リクエストの本文は、出さない。Discord IDは、出してよい。

export type LogEvent =
  | 'auth.fail'
  | 'auth.ok'
  | 'sync.result'
  | 'sync.warn'
  | 'purge.result'
  | 'discord.error'
  | 'notify.result'
  | 'notice.failed'
  | 'notify.failed'
  | 'ratelimit.hit'
  | 'node.eol.stopped'
  | 'node.eol.notice_failed'
  | 'env.invalid'
  | 'error.unhandled'

export function log(
  event: LogEvent,
  fields: Record<string, string | number | boolean | null | undefined> = {},
): void {
  console.log(JSON.stringify({ event, ...fields }))
}
