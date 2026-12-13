// 署名の検証(Ed25519。公開鍵は、Botごと)。docs/06-internals.md の9.1。

import { verifyKey } from 'discord-interactions'

/** 検証に成功したら true。ヘッダーがない、鍵が不正、署名が違う場合は false(例外にしない)。 */
export async function verifySignature(
  body: string,
  signature: string | undefined,
  timestamp: string | undefined,
  publicKey: string,
): Promise<boolean> {
  if (!signature || !timestamp) return false
  try {
    return await verifyKey(body, signature, timestamp, publicKey)
  } catch {
    return false
  }
}
