import { SECONDS_PER_DAY } from '../../shared/time'
import { GRACE_SECONDS } from '../services/sync-plan'
import { deleteDiceSettingsOfNonMembers } from './dice-settings'

export type PurgeCounts = {
  users: number
  schedules: number
  games: number
  auditLogs: number
  sessions: number
  /** メンバーでなくなった人の、ダイスBotの設定 */
  diceSettings: number
}

/**
 * 定期のCronだけが行う削除(docs/03-data.md の7章「同期Cron: 削除」)。同期が成功した回にだけ実行する。
 * @param oldestScheduleDate 個人予定を残す、最も古い日付(今日(JST)の1か月前)
 * @param memberDiscordIds 今のサーバーのメンバーのID(同期で取得したもの)。省略時は、ダイスBotの設定を消さない
 */
export async function purgeExpired(
  db: D1Database,
  now: number,
  oldestScheduleDate: string,
  memberDiscordIds?: string[],
): Promise<PurgeCounts> {
  const results = await db.batch([
    // 猶予(3日)切れのユーザー(子の行は、外部キーのCASCADEで消える)
    db
      .prepare(`DELETE FROM users WHERE left_at IS NOT NULL AND left_at <= ?1 RETURNING id`)
      .bind(now - GRACE_SECONDS),
    db.prepare(`DELETE FROM user_schedules WHERE date < ?1`).bind(oldestScheduleDate),
    db
      .prepare(`DELETE FROM games WHERE status = 'ended' AND ended_at <= ?1 RETURNING id`)
      .bind(now - 180 * SECONDS_PER_DAY),
    db.prepare(`DELETE FROM audit_logs WHERE created_at <= ?1`).bind(now - 90 * SECONDS_PER_DAY),
    db.prepare(`DELETE FROM auth_sessions WHERE expires_at <= ?1`).bind(now),
  ])
  // `meta.changes` には、外部キーのCASCADEで消えた子の行も含まれる。親(ユーザー・卓)は、RETURNING の行数で数える
  const changes = results.map((result) => result.meta.changes)
  return {
    users: results[0]?.results.length ?? 0,
    schedules: changes[1] ?? 0,
    games: results[2]?.results.length ?? 0,
    auditLogs: changes[3] ?? 0,
    sessions: changes[4] ?? 0,
    diceSettings: memberDiscordIds ? await deleteDiceSettingsOfNonMembers(db, memberDiscordIds) : 0,
  }
}
