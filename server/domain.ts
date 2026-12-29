export const STAGES = [
  'RECEIVED',
  'DOCS_CHECKED',
  'SUBMITTED',
  'ISSUED',
  'DELIVERED',
  'ON_HOLD',
] as const

export type Stage = (typeof STAGES)[number]
export type ActiveStage = Exclude<Stage, 'ON_HOLD'>
export type ServiceCode = 'POLICE_CERT' | 'APOSTILLE' | 'FINGERPRINT'
export type Risk = 'LATE' | 'AT_RISK' | 'ON_TRACK' | 'DELIVERED'

export interface Order {
  reference: string
  customerName: string
  email: string
  service: ServiceCode
  receivedOn: string
  stage: Stage
  stageSince: string
  neededBy: string | null
  heldFrom: ActiveStage | null
  holdReason: string | null
}

export interface OrderView extends Order {
  dueDate: string
  risk: Risk
}

export class RuleError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly status = 409,
  ) {
    super(message)
    this.name = 'RuleError'
  }
}

export const SERVICE_TARGET_DAYS: Record<ServiceCode, number> = {
  POLICE_CERT: 10,
  APOSTILLE: 7,
  FINGERPRINT: 3,
}

const NEXT_STAGE: Partial<Record<ActiveStage, ActiveStage>> = {
  RECEIVED: 'DOCS_CHECKED',
  DOCS_CHECKED: 'SUBMITTED',
  SUBMITTED: 'ISSUED',
  ISSUED: 'DELIVERED',
}

export function isISODate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const parsed = new Date(`${value}T00:00:00.000Z`)
  return !Number.isNaN(parsed.valueOf()) && parsed.toISOString().slice(0, 10) === value
}

function dateAtUtcMidnight(value: string): Date {
  if (!isISODate(value)) throw new Error(`Invalid ISO date: ${value}`)
  return new Date(`${value}T00:00:00.000Z`)
}

function formatDate(value: Date): string {
  return value.toISOString().slice(0, 10)
}

export function addWorkingDays(startOn: string, days: number): string {
  const date = dateAtUtcMidnight(startOn)
  let remaining = days

  while (remaining > 0) {
    date.setUTCDate(date.getUTCDate() + 1)
    const weekday = date.getUTCDay()
    if (weekday !== 0 && weekday !== 6) remaining -= 1
  }

  return formatDate(date)
}

export function getDueDate(order: Pick<Order, 'receivedOn' | 'service'>): string {
  return addWorkingDays(order.receivedOn, SERVICE_TARGET_DAYS[order.service])
}

export function getRisk(order: Pick<OrderView, 'stage' | 'dueDate'>, asOfDate: string): Risk {
  if (order.stage === 'DELIVERED') return 'DELIVERED'
  if (order.dueDate < asOfDate) return 'LATE'
  if (order.dueDate <= addWorkingDays(asOfDate, 2)) return 'AT_RISK'
  return 'ON_TRACK'
}

export function nextStage(stage: Stage): ActiveStage {
  if (stage === 'ON_HOLD') {
    throw new RuleError('ORDER_ON_HOLD', 'Take the order off hold before moving it forward.')
  }
  const next = NEXT_STAGE[stage]
  if (!next) throw new RuleError('ORDER_DELIVERED', 'A delivered order cannot move to another stage.')
  return next
}

export function toOrderView(order: Order, asOfDate: string): OrderView {
  const dueDate = getDueDate(order)
  return { ...order, dueDate, risk: getRisk({ stage: order.stage, dueDate }, asOfDate) }
}

export function priorityReason(order: OrderView, asOfDate: string): string {
  if (order.risk === 'LATE') return `Past target date (${order.dueDate})`
  if (order.stage === 'ON_HOLD') return 'On hold — unblock this order'
  if (order.risk === 'AT_RISK') return `Target date is near (${order.dueDate})`
  if (order.neededBy && order.neededBy <= addWorkingDays(asOfDate, 2)) {
    return `Customer needs it by ${order.neededBy}`
  }
  return `Target date ${order.dueDate}`
}

export function rankOrders(orders: OrderView[]): OrderView[] {
  const urgency: Record<Risk, number> = {
    LATE: 0,
    AT_RISK: 2,
    ON_TRACK: 3,
    DELIVERED: 4,
  }

  return orders
    .filter((order) => order.stage !== 'DELIVERED')
    .sort((a, b) => {
      const aPriority = a.risk === 'LATE' ? 0 : a.stage === 'ON_HOLD' ? 1 : urgency[a.risk]
      const bPriority = b.risk === 'LATE' ? 0 : b.stage === 'ON_HOLD' ? 1 : urgency[b.risk]
      return (
        aPriority - bPriority ||
        a.dueDate.localeCompare(b.dueDate) ||
        (a.neededBy ?? '9999-12-31').localeCompare(b.neededBy ?? '9999-12-31') ||
        a.receivedOn.localeCompare(b.receivedOn) ||
        a.reference.localeCompare(b.reference)
      )
    })
}

export function customerStatusMessage(stage: Stage): string {
  const messages: Record<Stage, string> = {
    RECEIVED: 'We’ve received your order and will begin checking your documents.',
    DOCS_CHECKED: 'Your documents have been checked. We’re preparing your submission.',
    SUBMITTED: 'Your documents have been submitted for processing.',
    ISSUED: 'Your document has been issued and is being prepared for delivery.',
    DELIVERED: 'Your document has been delivered.',
    ON_HOLD: 'We need to review something before we can continue. We’ll contact you if we need more information.',
  }
  return messages[stage]
}

export function stageLabel(stage: Stage): string {
  const labels: Record<Stage, string> = {
    RECEIVED: 'Received',
    DOCS_CHECKED: 'Documents checked',
    SUBMITTED: 'Submitted',
    ISSUED: 'Issued',
    DELIVERED: 'Delivered',
    ON_HOLD: 'On hold',
  }
  return labels[stage]
}
