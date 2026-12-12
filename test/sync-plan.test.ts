import { describe, expect, it } from 'vitest'
import {
  GRACE_SECONDS,
  planSync,
  type DbUser,
  type EligibleMember,
} from '../src/worker/services/sync-plan'

const NOW = 2_000_000_000

const member = (discordId: string, patch: Partial<EligibleMember> = {}): EligibleMember => ({
  discordId,
  displayName: `name-${discordId}`,
  avatar: null,
  rankLevel: 2,
  term: 24,
  isAdmin: false,
  ...patch,
})
const user = (discordId: string, patch: Partial<DbUser> = {}): DbUser => ({
  ...member(discordId),
  id: `id-${discordId}`,
  leftAt: null,
  ...patch,
})

describe('planSync(docs/06-internals.md 10.6 の表)', () => {
  it('DBになし・資格あり → 新規', () => {
    const plan = planSync([], [member('1')], NOW)
    expect(plan.created.map((m) => m.discordId)).toEqual(['1'])
  })

  it('在籍・資格あり → 変更がなければ何もしない', () => {
    const plan = planSync([user('1')], [member('1')], NOW)
    expect(plan).toEqual({ created: [], updated: [], left: [], returned: [], purgeable: [] })
  })

  it('在籍・資格あり → 変更があれば更新', () => {
    const plan = planSync([user('1')], [member('1', { rankLevel: 3, displayName: '改名' })], NOW)
    expect(plan.updated).toMatchObject([
      { id: 'id-1', rankLevel: 3, displayName: '改名', leftAt: null },
    ])
  })

  it('在籍・資格なし(またはメンバーでない) → left_at を設定', () => {
    const plan = planSync([user('1')], [], NOW)
    expect(plan.left.map((u) => u.id)).toEqual(['id-1'])
  })

  it('left_at あり・資格あり → 復帰(項目も更新する)', () => {
    const plan = planSync([user('1', { leftAt: NOW - 100 })], [member('1', { term: 25 })], NOW)
    expect(plan.returned).toMatchObject([{ id: 'id-1', term: 25, leftAt: null }])
  })

  it('left_at あり(猶予内)・資格なし → 変更なし', () => {
    const plan = planSync([user('1', { leftAt: NOW - GRACE_SECONDS + 1 })], [], NOW)
    expect(plan.purgeable).toEqual([])
    expect(plan.left).toEqual([])
  })

  it('left_at あり(猶予切れ)・資格なし → 削除の対象(削除は、Cronだけが行う)', () => {
    const plan = planSync([user('1', { leftAt: NOW - GRACE_SECONDS })], [], NOW)
    expect(plan.purgeable.map((u) => u.id)).toEqual(['id-1'])
  })

  it('管理者ロールの付与・剥奪を、更新として検出する', () => {
    const plan = planSync([user('1')], [member('1', { isAdmin: true })], NOW)
    expect(plan.updated).toHaveLength(1)
  })
})
