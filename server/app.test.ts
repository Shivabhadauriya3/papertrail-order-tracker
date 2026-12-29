import Database from 'better-sqlite3'
import request from 'supertest'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createApp } from './app.js'
import { initializeDatabase } from './db.js'
import type { Order } from './domain.js'

const orders: Order[] = [
  {
    reference: 'PT-TEST',
    customerName: 'Test Customer',
    email: 'Test.Customer@example.com ',
    service: 'FINGERPRINT',
    receivedOn: '2027-01-08',
    stage: 'RECEIVED',
    stageSince: '2027-01-08',
    neededBy: null,
    heldFrom: null,
    holdReason: null,
  },
  {
    reference: 'PT-HOLD',
    customerName: 'Held Customer',
    email: 'held@example.com',
    service: 'POLICE_CERT',
    receivedOn: '2027-01-04',
    stage: 'ON_HOLD',
    stageSince: '2027-01-06',
    neededBy: null,
    heldFrom: 'RECEIVED',
    holdReason: 'Internal passport note',
  },
  {
    reference: 'PT-DONE',
    customerName: 'Done Customer',
    email: 'done@example.com',
    service: 'APOSTILLE',
    receivedOn: '2026-12-21',
    stage: 'DELIVERED',
    stageSince: '2027-01-05',
    neededBy: null,
    heldFrom: null,
    holdReason: null,
  },
]

describe('order API', () => {
  let db: Database.Database
  let app: ReturnType<typeof createApp>

  beforeEach(() => {
    process.env.AS_OF_DATE = '2027-01-11'
    db = new Database(':memory:')
    initializeDatabase(db, orders)
    app = createApp(db)
  })

  afterEach(() => {
    db.close()
    delete process.env.AS_OF_DATE
  })

  it('advances only one stage and records who changed it', async () => {
    const response = await request(app)
      .post('/api/orders/PT-TEST/advance')
      .send({ actor: '  Alex Morgan  ' })

    expect(response.status).toBe(200)
    expect(response.body.order.stage).toBe('DOCS_CHECKED')

    const detail = await request(app).get('/api/orders/PT-TEST')
    expect(detail.body.history).toHaveLength(1)
    expect(detail.body.history[0]).toMatchObject({
      from_stage: 'RECEIVED',
      to_stage: 'DOCS_CHECKED',
      actor: 'Alex Morgan',
    })
  })

  it('rejects advancing an order on hold or delivered', async () => {
    const held = await request(app).post('/api/orders/PT-HOLD/advance').send({ actor: 'Alex' })
    const delivered = await request(app).post('/api/orders/PT-DONE/advance').send({ actor: 'Alex' })

    expect(held.status).toBe(409)
    expect(held.body.error.code).toBe('ORDER_ON_HOLD')
    expect(delivered.status).toBe(409)
    expect(delivered.body.error.code).toBe('ORDER_DELIVERED')
  })

  it('requires a hold reason and resumes to the exact stage the order left', async () => {
    const invalidHold = await request(app).post('/api/orders/PT-TEST/hold').send({ actor: 'Alex', reason: ' ' })
    expect(invalidHold.status).toBe(400)

    const held = await request(app)
      .post('/api/orders/PT-TEST/hold')
      .send({ actor: 'Alex', reason: 'Waiting for a readable scan' })
    expect(held.body.order.stage).toBe('ON_HOLD')
    expect(held.body.order.heldFrom).toBe('RECEIVED')

    const resumed = await request(app).post('/api/orders/PT-TEST/resume').send({ actor: 'Alex' })
    expect(resumed.status).toBe(200)
    expect(resumed.body.order.stage).toBe('RECEIVED')
    expect(resumed.body.order.heldFrom).toBeNull()

    const detail = await request(app).get('/api/orders/PT-TEST')
    expect(detail.body.history).toHaveLength(2)
  })

  it('matches email case-insensitively and never returns internal hold reasons', async () => {
    const response = await request(app)
      .post('/api/customer-status')
      .send({ reference: 'pt-hold', email: 'HELD@example.com ' })

    expect(response.status).toBe(200)
    expect(response.body.status).toMatchObject({ reference: 'PT-HOLD', stage: 'ON_HOLD' })
    expect(JSON.stringify(response.body)).not.toContain('Internal passport note')

    const wrongEmail = await request(app)
      .post('/api/customer-status')
      .send({ reference: 'PT-HOLD', email: 'wrong@example.com' })
    expect(wrongEmail.status).toBe(404)
  })

  it('filters orders by stage and due risk', async () => {
    const atRisk = await request(app).get('/api/orders?risk=at-risk')
    const held = await request(app).get('/api/orders?stage=ON_HOLD')

    expect(atRisk.body.orders.map((order: Order) => order.reference)).toEqual(['PT-TEST'])
    expect(held.body.orders.map((order: Order) => order.reference)).toEqual(['PT-HOLD'])
  })
})
