import express, { type ErrorRequestHandler, type Response } from 'express'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import type Database from 'better-sqlite3'
import { getAsOfDate } from './config.js'
import type { Order, Stage } from './domain.js'
import {
  customerStatusMessage,
  getDueDate,
  nextStage,
  RuleError,
  stageLabel,
  STAGES,
  toOrderView,
} from './domain.js'

interface OrderRow {
  reference: string
  customer_name: string
  email: string
  service: Order['service']
  received_on: string
  stage: Stage
  stage_since: string
  needed_by: string | null
  held_from: Order['heldFrom']
  hold_reason: string | null
}

interface HistoryRow {
  id: number
  from_stage: Stage | null
  to_stage: Stage
  note: string
  actor: string
  created_at: string
}

function fromRow(row: OrderRow): Order {
  return {
    reference: row.reference,
    customerName: row.customer_name,
    email: row.email,
    service: row.service,
    receivedOn: row.received_on,
    stage: row.stage,
    stageSince: row.stage_since,
    neededBy: row.needed_by,
    heldFrom: row.held_from,
    holdReason: row.hold_reason,
  }
}

function readOrder(db: Database.Database, reference: string): Order | undefined {
  const row = db.prepare('SELECT * FROM orders WHERE reference = ?').get(reference) as
    | OrderRow
    | undefined
  return row ? fromRow(row) : undefined
}

function listOrders(db: Database.Database): Order[] {
  const rows = db.prepare('SELECT * FROM orders ORDER BY received_on, reference').all() as OrderRow[]
  return rows.map(fromRow)
}

function readActor(body: unknown): string | null {
  if (!body || typeof body !== 'object' || !('actor' in body)) return null
  const actor = body.actor
  if (typeof actor !== 'string') return null
  const normalized = actor.trim()
  return normalized.length > 0 && normalized.length <= 80 ? normalized : null
}

function respondWithRuleError(res: Response, error: RuleError): void {
  res.status(error.status).json({ error: { code: error.code, message: error.message } })
}

function recordHistory(
  db: Database.Database,
  reference: string,
  fromStage: Stage,
  toStage: Stage,
  note: string,
  actor: string,
): void {
  db.prepare(`
    INSERT INTO order_history (order_reference, from_stage, to_stage, note, actor, created_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(reference, fromStage, toStage, note, actor, new Date().toISOString())
}

export function createApp(db: Database.Database) {
  const app = express()
  app.use(express.json({ limit: '32kb' }))

  app.get('/api/orders', (req, res) => {
    const stageParam = req.query.stage
    const riskParam = req.query.risk
    if (
      (stageParam !== undefined && typeof stageParam !== 'string') ||
      (riskParam !== undefined && typeof riskParam !== 'string')
    ) {
      return res.status(400).json({ error: { code: 'INVALID_FILTER', message: 'Invalid filter.' } })
    }

    if (stageParam && !STAGES.includes(stageParam as Stage)) {
      return res.status(400).json({ error: { code: 'INVALID_STAGE', message: 'Unknown order stage.' } })
    }
    if (riskParam && !['late', 'at-risk'].includes(riskParam)) {
      return res.status(400).json({ error: { code: 'INVALID_RISK', message: 'Unknown risk filter.' } })
    }

    const asOfDate = getAsOfDate()
    let orders = listOrders(db).map((order) => toOrderView(order, asOfDate))
    if (stageParam) orders = orders.filter((order) => order.stage === stageParam)
    if (riskParam === 'late') orders = orders.filter((order) => order.risk === 'LATE')
    if (riskParam === 'at-risk') orders = orders.filter((order) => order.risk === 'AT_RISK')
    return res.json({ asOfDate, orders })
  })

  app.get('/api/orders/:reference', (req, res) => {
    const order = readOrder(db, req.params.reference)
    if (!order) {
      return res.status(404).json({ error: { code: 'ORDER_NOT_FOUND', message: 'Order not found.' } })
    }
    const history = db.prepare(`
      SELECT id, from_stage, to_stage, note, actor, created_at
      FROM order_history
      WHERE order_reference = ?
      ORDER BY id
    `).all(order.reference) as HistoryRow[]
    return res.json({ order: toOrderView(order, getAsOfDate()), history })
  })

  app.post('/api/orders/:reference/advance', (req, res) => {
    const actor = readActor(req.body)
    if (!actor) {
      return res.status(400).json({
        error: { code: 'INVALID_ACTOR', message: 'Enter your name (up to 80 characters).' },
      })
    }

    try {
      const advance = db.transaction(() => {
        const order = readOrder(db, req.params.reference)
        if (!order) throw new RuleError('ORDER_NOT_FOUND', 'Order not found.', 404)
        const toStage = nextStage(order.stage)
        db.prepare('UPDATE orders SET stage = ?, stage_since = ? WHERE reference = ?')
          .run(toStage, getAsOfDate(), order.reference)
        recordHistory(db, order.reference, order.stage, toStage, 'Moved to next stage', actor)
        return readOrder(db, order.reference)!
      })
      return res.json({ order: toOrderView(advance(), getAsOfDate()) })
    } catch (error) {
      if (error instanceof RuleError) return respondWithRuleError(res, error)
      throw error
    }
  })

  app.post('/api/orders/:reference/hold', (req, res) => {
    const actor = readActor(req.body)
    const reason =
      req.body && typeof req.body === 'object' && 'reason' in req.body && typeof req.body.reason === 'string'
        ? req.body.reason.trim()
        : ''
    if (!actor) {
      return res.status(400).json({
        error: { code: 'INVALID_ACTOR', message: 'Enter your name (up to 80 characters).' },
      })
    }
    if (!reason || reason.length > 500) {
      return res.status(400).json({
        error: { code: 'INVALID_HOLD_REASON', message: 'Enter a hold reason (up to 500 characters).' },
      })
    }

    try {
      const hold = db.transaction(() => {
        const order = readOrder(db, req.params.reference)
        if (!order) throw new RuleError('ORDER_NOT_FOUND', 'Order not found.', 404)
        if (order.stage === 'DELIVERED') {
          throw new RuleError('ORDER_DELIVERED', 'A delivered order cannot be put on hold.')
        }
        if (order.stage === 'ON_HOLD') {
          throw new RuleError('ORDER_ALREADY_ON_HOLD', 'This order is already on hold.')
        }
        db.prepare(`
          UPDATE orders
          SET stage = 'ON_HOLD', stage_since = ?, held_from = ?, hold_reason = ?
          WHERE reference = ?
        `).run(getAsOfDate(), order.stage, reason, order.reference)
        recordHistory(db, order.reference, order.stage, 'ON_HOLD', `Put on hold: ${reason}`, actor)
        return readOrder(db, order.reference)!
      })
      return res.json({ order: toOrderView(hold(), getAsOfDate()) })
    } catch (error) {
      if (error instanceof RuleError) return respondWithRuleError(res, error)
      throw error
    }
  })

  app.post('/api/orders/:reference/resume', (req, res) => {
    const actor = readActor(req.body)
    if (!actor) {
      return res.status(400).json({
        error: { code: 'INVALID_ACTOR', message: 'Enter your name (up to 80 characters).' },
      })
    }

    try {
      const resume = db.transaction(() => {
        const order = readOrder(db, req.params.reference)
        if (!order) throw new RuleError('ORDER_NOT_FOUND', 'Order not found.', 404)
        if (order.stage !== 'ON_HOLD') {
          throw new RuleError('ORDER_NOT_ON_HOLD', 'Only an order on hold can be resumed.')
        }
        if (!order.heldFrom) {
          throw new RuleError(
            'INVALID_HOLD_STATE',
            'This order has no previous stage recorded; contact an administrator.',
          )
        }
        const toStage = order.heldFrom
        db.prepare(`
          UPDATE orders
          SET stage = ?, stage_since = ?, held_from = NULL, hold_reason = NULL
          WHERE reference = ?
        `).run(toStage, getAsOfDate(), order.reference)
        recordHistory(db, order.reference, 'ON_HOLD', toStage, 'Removed from hold', actor)
        return readOrder(db, order.reference)!
      })
      return res.json({ order: toOrderView(resume(), getAsOfDate()) })
    } catch (error) {
      if (error instanceof RuleError) return respondWithRuleError(res, error)
      throw error
    }
  })

  app.post('/api/customer-status', (req, res) => {
    const body: unknown = req.body
    if (
      !body ||
      typeof body !== 'object' ||
      !('reference' in body) ||
      typeof body.reference !== 'string' ||
      !('email' in body) ||
      typeof body.email !== 'string'
    ) {
      return res.status(400).json({
        error: { code: 'INVALID_LOOKUP', message: 'Enter an order reference and email address.' },
      })
    }

    const reference = body.reference.trim().toUpperCase()
    const email = body.email.trim().toLowerCase()
    const order = readOrder(db, reference)
    if (!order || order.email.trim().toLowerCase() !== email) {
      return res.status(404).json({
        error: { code: 'ORDER_NOT_FOUND', message: 'We couldn’t find an order with those details.' },
      })
    }

    return res.json({
      status: {
        reference: order.reference,
        customerName: order.customerName,
        service: order.service,
        stage: order.stage,
        stageLabel: stageLabel(order.stage),
        message: customerStatusMessage(order.stage),
        targetDate: getDueDate(order),
      },
    })
  })

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: { code: 'NOT_FOUND', message: 'API endpoint not found.' } })
  })

  const distPath = resolve(process.cwd(), 'dist')
  if (existsSync(resolve(distPath, 'index.html'))) {
    app.use(express.static(distPath))
    app.get('*path', (_req, res) => res.sendFile(resolve(distPath, 'index.html')))
  }

  const errorHandler: ErrorRequestHandler = (error, _req, res, _next) => {
    if (error instanceof SyntaxError) {
      return res.status(400).json({ error: { code: 'INVALID_JSON', message: 'Request body must be valid JSON.' } })
    }
    console.error('Unhandled request error:', error)
    return res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'An unexpected error occurred.' } })
  }
  app.use(errorHandler)

  return app
}
