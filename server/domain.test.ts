import { describe, expect, it } from 'vitest'
import {
  addWorkingDays,
  getDueDate,
  getRisk,
  nextStage,
  rankOrders,
  toOrderView,
  type Order,
} from './domain.js'

const sampleOrder: Order = {
  reference: 'PT-TEST',
  customerName: 'Test Customer',
  email: 'test@example.com',
  service: 'FINGERPRINT',
  receivedOn: '2027-01-08',
  stage: 'RECEIVED',
  stageSince: '2027-01-08',
  neededBy: null,
  heldFrom: null,
  holdReason: null,
}

describe('working-day targets', () => {
  it('starts counting on the first working day after receipt', () => {
    expect(addWorkingDays('2027-01-08', 3)).toBe('2027-01-13')
    expect(getDueDate({ receivedOn: '2027-01-08', service: 'FINGERPRINT' })).toBe('2027-01-13')
  })

  it('classifies late and upcoming target dates against the fixed as-of date', () => {
    expect(getRisk({ stage: 'SUBMITTED', dueDate: '2027-01-08' }, '2027-01-11')).toBe('LATE')
    expect(getRisk({ stage: 'RECEIVED', dueDate: '2027-01-11' }, '2027-01-11')).toBe('AT_RISK')
    expect(getRisk({ stage: 'RECEIVED', dueDate: '2027-01-13' }, '2027-01-11')).toBe('AT_RISK')
    expect(getRisk({ stage: 'RECEIVED', dueDate: '2027-01-14' }, '2027-01-11')).toBe('ON_TRACK')
    expect(getRisk({ stage: 'DELIVERED', dueDate: '2027-01-01' }, '2027-01-11')).toBe('DELIVERED')
  })
})

describe('workflow and prioritization', () => {
  it('rejects moving a held order and a delivered order forward', () => {
    expect(() => nextStage('ON_HOLD')).toThrow('Take the order off hold')
    expect(() => nextStage('DELIVERED')).toThrow('delivered order cannot move')
    expect(nextStage('RECEIVED')).toBe('DOCS_CHECKED')
  })

  it('ranks late and held work ahead of routine work and excludes delivered orders', () => {
    const orders = [
      toOrderView({ ...sampleOrder, reference: 'TRACK', service: 'POLICE_CERT' }, '2027-01-11'),
      toOrderView({ ...sampleOrder, reference: 'LATE', receivedOn: '2026-12-01', service: 'POLICE_CERT' }, '2027-01-11'),
      toOrderView({ ...sampleOrder, reference: 'RISK' }, '2027-01-11'),
      toOrderView({ ...sampleOrder, reference: 'HOLD', stage: 'ON_HOLD', heldFrom: 'RECEIVED' }, '2027-01-11'),
      toOrderView({ ...sampleOrder, reference: 'DONE', stage: 'DELIVERED' }, '2027-01-11'),
    ]
    expect(rankOrders(orders).map((order) => order.reference)).toEqual([
      'LATE',
      'HOLD',
      'RISK',
      'TRACK',
    ])
  })
})
