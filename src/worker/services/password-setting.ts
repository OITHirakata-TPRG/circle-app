// ID/Passの設定(docs/04-api.md の4.5)。ログイン中のユーザーが、自分の分だけ設定する。

import { deletePasswordIdentity, findLoginIdOf, upsertPasswordIdentity } from '../db/identities'
import { errors } from '../lib/errors'
import { newId } from '../lib/ids'
import { hashPassword } from '../lib/password'
import { recordWebAudit } from './audit'
import type { Deps } from './deps'
import type { DbUser } from './sync-plan'

export const getLoginId = (deps: Deps, user: DbUser) => findLoginIdOf(deps.db, user.id)

/** 設定・変更。IDは、小文字で保存する。他のユーザーが使っているIDは、`login_id_taken`。 */
export async function setPassword(
  deps: Deps,
  user: DbUser,
  input: { loginId: string; password: string },
): Promise<void> {
  const loginId = input.loginId.toLowerCase()
  const saved = await upsertPasswordIdentity(deps.db, {
    id: newId(),
    userId: user.id,
    loginId,
    secretHash: await hashPassword(input.password),
    now: deps.now,
  })
  if (!saved) throw errors.loginIdTaken()
  // パスワードやハッシュは、記録しない
  await recordWebAudit(deps, user, {
    action: 'user.password.set',
    targetType: 'user',
    targetId: user.id,
    byAdmin: false,
  })
}

export async function removePassword(deps: Deps, user: DbUser): Promise<void> {
  if (!(await deletePasswordIdentity(deps.db, user.id))) throw errors.notFound()
  await recordWebAudit(deps, user, {
    action: 'user.password.remove',
    targetType: 'user',
    targetId: user.id,
    byAdmin: false,
  })
}
