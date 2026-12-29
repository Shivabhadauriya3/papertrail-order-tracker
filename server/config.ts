import { resolve } from 'node:path'
import { isISODate } from './domain.js'

const DEFAULT_AS_OF_DATE = '2027-01-11'

export function getAsOfDate(): string {
  const value = process.env.AS_OF_DATE ?? DEFAULT_AS_OF_DATE
  if (!isISODate(value)) {
    throw new Error(`AS_OF_DATE must be a valid YYYY-MM-DD date; received "${value}".`)
  }
  return value
}

export function getDatabasePath(): string {
  return resolve(process.env.DATABASE_PATH ?? 'data/orders.db')
}
