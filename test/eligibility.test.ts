import { describe, expect, it } from 'vitest'
import {
  buildTermByRoleId,
  displayNameOf,
  judgeEligibility,
  parseTermRoleName,
} from '../src/worker/services/eligibility'

const ADMIN = 'admin'
const config = {
  adminRoleId: ADMIN,
  rankRoleMap: { r1: 1, r2: 2, r3: 3 },
  termByRoleId: { t24: 24, t25: 25 },
}
const judge = (roles: string[], isBot = false) => judgeEligibility({ roles, isBot }, config)

describe('judgeEligibility(docs/06-internals.md 10.1 の表)', () => {
  it('階級2、24期 → 資格あり', () => {
    expect(judge(['r2', 't24'])).toMatchObject({ eligible: true, rankLevel: 2, term: 24 })
  })
  it('階級なし、管理者ロールあり → 資格あり(階級は null)', () => {
    expect(judge([ADMIN])).toMatchObject({ eligible: true, rankLevel: null, isAdmin: true })
  })
  it('階級なし、管理者でもない → 資格なし', () => {
    expect(judge([]).eligible).toBe(false)
  })
  it('階級なし、25期 → 資格なし(期のロールは、資格に関係しない)', () => {
    expect(judge(['t25']).eligible).toBe(false)
  })
  it('階級1と階級3 → 3を採用し、警告する', () => {
    expect(judge(['r1', 'r3'])).toMatchObject({ rankLevel: 3, warnings: ['multiple_ranks'] })
  })
  it('24期と25期 → 25を採用し、警告する', () => {
    expect(judge(['r1', 't24', 't25'])).toMatchObject({ term: 25, warnings: ['multiple_terms'] })
  })
  it('期のロールなし → term は null', () => {
    expect(judge(['r1'])).toMatchObject({ eligible: true, term: null })
  })
  it('Botアカウント → 対象外', () => {
    expect(judge(['r3', ADMIN], true).eligible).toBe(false)
  })
})

describe('parseTermRoleName', () => {
  it('接尾辞「期」、全角の数字・空白を許す', () => {
    expect(parseTermRoleName('24期', '', '期')).toBe(24)
    expect(parseTermRoleName(' ２５期 ', '', '期')).toBe(25)
  })
  it('完全一致だけを対象にする', () => {
    expect(parseTermRoleName('24期生', '', '期')).toBeNull()
    expect(parseTermRoleName('第24期', '', '期')).toBeNull()
    expect(parseTermRoleName('1234期', '', '期')).toBeNull()
    expect(parseTermRoleName('0期', '', '期')).toBeNull()
  })
  it('接頭辞・接尾辞の正規表現の特殊文字は、エスケープする', () => {
    expect(parseTermRoleName('(24)', '(', ')')).toBe(24)
    expect(parseTermRoleName('x24', '.', '')).toBeNull()
  })
})

describe('buildTermByRoleId', () => {
  const roles = [
    { id: 'a', name: '24期' },
    { id: 'b', name: '管理者' },
    { id: 'c', name: '25期' },
  ]
  it('名前から読み取る', () => {
    expect(buildTermByRoleId(roles, { prefix: '', suffix: '期' })).toEqual({ a: 24, c: 25 })
  })
  it('TERM_ROLE_MAP を優先する', () => {
    expect(
      buildTermByRoleId(roles, { prefix: '', suffix: '期', termRoleMap: { a: 30, z: 31 } }),
    ).toEqual({
      a: 30,
      c: 25,
      z: 31,
    })
  })
})

describe('displayNameOf', () => {
  it('ニックネーム > グローバル表示名 > ユーザー名', () => {
    const user = { username: 'u', global_name: 'g' }
    expect(displayNameOf({ nick: 'n', user })).toBe('n')
    expect(displayNameOf({ nick: null, user })).toBe('g')
    expect(displayNameOf({ nick: null, user: { username: 'u', global_name: null } })).toBe('u')
  })
})
