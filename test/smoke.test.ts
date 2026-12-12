import { describe, expect, it } from 'vitest'
import app from '../src/worker/index'

describe('worker', () => {
  it('GET /api/ が応答する', async () => {
    const res = await app.request('/api/')
    expect(res.status).toBe(200)
  })
})
