// パスワードのハッシュ(docs/06-internals.md の5.5)。
// WorkersのWebCryptoにある PBKDF2-SHA256 を使う(scrypt・Argon2は使えない)。
// 反復回数は、無料枠のCPU時間(10ms)に収めるため、控えめにしてある。値の中に回数を持つので、あとから上げられる。

import { timingSafeEqual } from './crypto'

/** 新しく作るハッシュの反復回数。Workersの上限は100,000回 */
export const PASSWORD_ITERATIONS = 10_000
const MAX_ITERATIONS = 100_000
const PREFIX = 'pbkdf2-sha256'
const encoder = new TextEncoder()

function toBase64(bytes: Uint8Array): string {
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary)
}

function fromBase64(text: string): Uint8Array | null {
  try {
    return Uint8Array.from(atob(text), (char) => char.charCodeAt(0))
  } catch {
    return null
  }
}

async function derive(password: string, salt: Uint8Array, iterations: number): Promise<string> {
  const key = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, [
    'deriveBits',
  ])
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: salt as BufferSource, iterations },
    key,
    256,
  )
  return toBase64(new Uint8Array(bits))
}

/** `pbkdf2-sha256$反復回数$salt$hash`(salt・hashは base64)。 */
export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16))
  const hash = await derive(password, salt, PASSWORD_ITERATIONS)
  return `${PREFIX}$${PASSWORD_ITERATIONS}$${toBase64(salt)}$${hash}`
}

/** 比較用のダミー(IDが存在しないときも、同じ時間をかける)。どのパスワードにも一致しない。 */
export const DUMMY_HASH = `${PREFIX}$${PASSWORD_ITERATIONS}$${'A'.repeat(22)}==$${'A'.repeat(43)}=`

/** 形式が不正な保存値は、一致しない扱い。反復回数は、上限を超えるものを受け付けない。 */
export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [prefix, rawIterations, rawSalt, expected] = stored.split('$')
  const iterations = Number(rawIterations)
  const salt = rawSalt ? fromBase64(rawSalt) : null
  if (
    prefix !== PREFIX ||
    !expected ||
    !salt ||
    !Number.isInteger(iterations) ||
    iterations < 1 ||
    iterations > MAX_ITERATIONS
  ) {
    return false
  }
  return timingSafeEqual(await derive(password, salt, iterations), expected)
}
