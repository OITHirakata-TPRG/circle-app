const NEXT_MAX_LENGTH = 200

/**
 * ログイン後の戻り先。`/` で始まり、`//` や `\` を含まず、長さに上限のある相対パスだけを許可する。
 * それ以外は `/`(オープンリダイレクトの防止)。サーバーと画面の両方で、同じ関数を使う。
 */
export function sanitizeNext(next: string | undefined | null): string {
  if (!next || next.length > NEXT_MAX_LENGTH) return '/'
  if (!next.startsWith('/') || next.startsWith('//') || next.includes('\\')) return '/'
  // 制御文字(改行など)は、リダイレクトに使わせない
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(next)) return '/'
  return next
}
