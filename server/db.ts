import Database from 'better-sqlite3'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import type { Order } from './domain.js'
import { isISODate, STAGES } from './domain.js'

const SERVICES = ['POLICE_CERT', 'APOSTILLE', 'FINGERPRINT']
const ACTIVE_STAGES = STAGES.filter((stage) => stage !== 'ON_HOLD')

function isOrder(value: unknown): value is Order {
  if (!value || typeof value !== 'object') return false
  const order = value as Record<string, unknown>
  const nullableDate = (date: unknown) => date === null || (typeof date === 'string' && isISODate(date))
  return (
    typeof order.reference === 'string' &&
    typeof order.customerName === 'string' &&
    typeof order.email === 'string' &&
    typeof order.service === 'string' &&
    SERVICES.includes(order.service) &&
    typeof order.receivedOn === 'string' &&
    isISODate(order.receivedOn) &&
    typeof order.stage === 'string' &&
    STAGES.includes(order.stage as (typeof STAGES)[number]) &&
    typeof order.stageSince === 'string' &&
    isISODate(order.stageSince) &&
    nullableDate(order.neededBy) &&
    (order.heldFrom === null ||
      (typeof order.heldFrom === 'string' &&
        ACTIVE_STAGES.includes(order.heldFrom as (typeof ACTIVE_STAGES)[number]))) &&
    (order.holdReason === null || typeof order.holdReason === 'string')
  )
}

export function loadSeedOrders(): Order[] {
  const path = resolve(process.cwd(), 'data/orders.json')
  const parsed: unknown = JSON.parse(readFileSync(path, 'utf8'))
  if (!Array.isArray(parsed) || !parsed.every(isOrder)) {
    throw new Error(`Sample data at ${path} is not a valid array of orders.`)
  }
  return parsed
}

export function initializeDatabase(db: Database.Database, seed = loadSeedOrders()): void {
  db.pragma('foreign_keys = ON')
  db.exec(`
    CREATE TABLE IF NOT EXISTS orders (
      reference TEXT PRIMARY KEY,
      customer_name TEXT NOT NULL,
      email TEXT NOT NULL,
      service TEXT NOT NULL CHECK (service IN ('POLICE_CERT', 'APOSTILLE', 'FINGERPRINT')),
      received_on TEXT NOT NULL,
      stage TEXT NOT NULL CHECK (stage IN ('RECEIVED', 'DOCS_CHECKED', 'SUBMITTED', 'ISSUED', 'DELIVERED', 'ON_HOLD')),
      stage_since TEXT NOT NULL,
      needed_by TEXT,
      held_from TEXT,
      hold_reason TEXT
    );
    CREATE TABLE IF NOT EXISTS order_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_reference TEXT NOT NULL REFERENCES orders(reference),
      from_stage TEXT,
      to_stage TEXT NOT NULL,
      note TEXT NOT NULL,
      actor TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS order_history_reference_idx
      ON order_history(order_reference, id DESC);
  `)

  const insert = db.prepare(`
    INSERT OR IGNORE INTO orders (
      reference, customer_name, email, service, received_on, stage,
      stage_since, needed_by, held_from, hold_reason
    ) VALUES (
      @reference, @customerName, @email, @service, @receivedOn, @stage,
      @stageSince, @neededBy, @heldFrom, @holdReason
    )
  `)
  const seedOrders = db.transaction((orders: Order[]) => {
    for (const order of orders) insert.run(order)
  })
  seedOrders(seed)
}

export function openDatabase(path: string): Database.Database {
  const db = new Database(path)
  initializeDatabase(db)
  return db
}
