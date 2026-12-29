import type { OrderView, Stage } from '../server/domain.js'

export interface HistoryEntry {
  id: number
  from_stage: Stage | null
  to_stage: Stage
  note: string
  actor: string
  created_at: string
}

export interface OrderDetail {
  order: OrderView
  history: HistoryEntry[]
}

export interface CustomerStatus {
  reference: string
  customerName: string
  service: string
  stage: Stage
  stageLabel: string
  message: string
  targetDate: string
}

interface ApiError {
  error?: {
    message?: string
  }
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    ...init,
    headers: { 'Content-Type': 'application/json', ...init?.headers },
  })
  const payload: unknown = await response.json()
  if (!response.ok) {
    const message =
      payload && typeof payload === 'object' && 'error' in payload
        ? (payload as ApiError).error?.message
        : undefined
    throw new Error(message ?? `Request failed with status ${response.status}.`)
  }
  return payload as T
}

export async function fetchOrders(): Promise<{ asOfDate: string; orders: OrderView[] }> {
  return request('/api/orders')
}

export async function fetchOrder(reference: string): Promise<OrderDetail> {
  return request(`/api/orders/${encodeURIComponent(reference)}`)
}

export async function advanceOrder(reference: string, actor: string): Promise<void> {
  await request(`/api/orders/${encodeURIComponent(reference)}/advance`, {
    method: 'POST',
    body: JSON.stringify({ actor }),
  })
}

export async function holdOrder(reference: string, actor: string, reason: string): Promise<void> {
  await request(`/api/orders/${encodeURIComponent(reference)}/hold`, {
    method: 'POST',
    body: JSON.stringify({ actor, reason }),
  })
}

export async function resumeOrder(reference: string, actor: string): Promise<void> {
  await request(`/api/orders/${encodeURIComponent(reference)}/resume`, {
    method: 'POST',
    body: JSON.stringify({ actor }),
  })
}

export async function lookupCustomerStatus(
  reference: string,
  email: string,
): Promise<CustomerStatus> {
  const result = await request<{ status: CustomerStatus }>('/api/customer-status', {
    method: 'POST',
    body: JSON.stringify({ reference, email }),
  })
  return result.status
}
