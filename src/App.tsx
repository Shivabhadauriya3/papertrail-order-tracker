import { useEffect, useMemo, useState } from 'react'
import {
  advanceOrder,
  fetchOrder,
  fetchOrders,
  holdOrder,
  lookupCustomerStatus,
  resumeOrder,
  type CustomerStatus,
  type HistoryEntry,
} from './api.js'
import type { OrderView, Risk, Stage } from '../server/domain.js'
import { nextStage, priorityReason, rankOrders, stageLabel } from '../server/domain.js'

type Page = 'orders' | 'priorities' | 'customer'
type RiskFilter = 'all' | 'late' | 'at-risk'

const SERVICE_LABELS: Record<OrderView['service'], string> = {
  POLICE_CERT: 'Police certificate',
  APOSTILLE: 'Apostille',
  FINGERPRINT: 'Fingerprinting',
}

const RISK_LABELS: Record<Risk, string> = {
  LATE: 'Late',
  AT_RISK: 'At risk',
  ON_TRACK: 'On track',
  DELIVERED: 'Delivered',
}

function formatDate(value: string): string {
  return new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(`${value}T00:00:00.000Z`))
}

function formatTimestamp(value: string): string {
  return new Intl.DateTimeFormat('en-GB', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(value))
}

function RiskBadge({ risk }: { risk: Risk }) {
  return <span className={`badge badge-${risk.toLowerCase().replace('_', '-')}`}>{RISK_LABELS[risk]}</span>
}

function App() {
  const [page, setPage] = useState<Page>('orders')
  const [orders, setOrders] = useState<OrderView[]>([])
  const [asOfDate, setAsOfDate] = useState('2027-01-11')
  const [stageFilter, setStageFilter] = useState<'ALL' | Stage>('ALL')
  const [riskFilter, setRiskFilter] = useState<RiskFilter>('all')
  const [selected, setSelected] = useState<OrderView | null>(null)
  const [history, setHistory] = useState<HistoryEntry[]>([])
  const [actor, setActor] = useState('')
  const [holdReason, setHoldReason] = useState('')
  const [showHoldForm, setShowHoldForm] = useState(false)
  const [busy, setBusy] = useState(false)
  const [loading, setLoading] = useState(true)
  const [detailLoading, setDetailLoading] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [customerReference, setCustomerReference] = useState('')
  const [customerEmail, setCustomerEmail] = useState('')
  const [customerStatus, setCustomerStatus] = useState<CustomerStatus | null>(null)
  const [customerError, setCustomerError] = useState('')
  const [customerBusy, setCustomerBusy] = useState(false)

  async function refreshOrders(): Promise<void> {
    const result = await fetchOrders()
    setOrders(result.orders)
    setAsOfDate(result.asOfDate)
  }

  useEffect(() => {
    refreshOrders()
      .catch((loadError: unknown) => {
        setError(loadError instanceof Error ? loadError.message : 'Could not load orders.')
      })
      .finally(() => setLoading(false))
  }, [])

  const visibleOrders = useMemo(
    () =>
      orders.filter(
        (order) =>
          (stageFilter === 'ALL' || order.stage === stageFilter) &&
          (riskFilter === 'all' ||
            (riskFilter === 'late' && order.risk === 'LATE') ||
            (riskFilter === 'at-risk' && order.risk === 'AT_RISK')),
      ),
    [orders, riskFilter, stageFilter],
  )

  const lateCount = orders.filter((order) => order.risk === 'LATE').length
  const atRiskCount = orders.filter((order) => order.risk === 'AT_RISK').length
  const openCount = orders.filter((order) => order.stage !== 'DELIVERED').length

  async function openOrder(order: OrderView): Promise<void> {
    setSelected(order)
    setHistory([])
    setError('')
    setNotice('')
    setShowHoldForm(false)
    setHoldReason('')
    setDetailLoading(true)
    try {
      const detail = await fetchOrder(order.reference)
      setSelected(detail.order)
      setHistory(detail.history)
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Could not load order history.')
    } finally {
      setDetailLoading(false)
    }
  }

  async function reloadSelected(reference: string): Promise<void> {
    await refreshOrders()
    const detail = await fetchOrder(reference)
    setSelected(detail.order)
    setHistory(detail.history)
  }

  async function runOrderAction(action: () => Promise<void>, successMessage: string): Promise<void> {
    if (!selected) return
    setBusy(true)
    setError('')
    setNotice('')
    try {
      await action()
      await reloadSelected(selected.reference)
      setNotice(successMessage)
      setShowHoldForm(false)
      setHoldReason('')
    } catch (actionError) {
      setError(actionError instanceof Error ? actionError.message : 'The order could not be updated.')
    } finally {
      setBusy(false)
    }
  }

  async function submitCustomerLookup(event: React.FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault()
    setCustomerBusy(true)
    setCustomerError('')
    setCustomerStatus(null)
    try {
      const result = await lookupCustomerStatus(customerReference, customerEmail)
      setCustomerStatus(result)
    } catch (lookupError) {
      setCustomerError(lookupError instanceof Error ? lookupError.message : 'Could not find that order.')
    } finally {
      setCustomerBusy(false)
    }
  }

  const priorityOrders = useMemo(
    () => rankOrders(orders).slice(0, 10),
    [orders],
  )

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <a className="brand" href="#" onClick={(event) => { event.preventDefault(); setPage('orders') }}>
          <span className="brand-mark" aria-hidden="true">P</span>
          <span><strong>papertrail</strong><small>DOCUMENT SERVICES</small></span>
        </a>
        <div className="side-label">WORKSPACE</div>
        <nav className="side-nav" aria-label="Main navigation">
          <button className={page === 'orders' ? 'nav-item active' : 'nav-item'} onClick={() => setPage('orders')}>
            <span className="nav-symbol">▤</span> Orders <span className="nav-count">{openCount}</span>
          </button>
          <button className={page === 'priorities' ? 'nav-item active' : 'nav-item'} onClick={() => setPage('priorities')}>
            <span className="nav-symbol">◷</span> Today’s priorities
          </button>
          <button className={page === 'customer' ? 'nav-item active' : 'nav-item'} onClick={() => setPage('customer')}>
            <span className="nav-symbol">⌕</span> Customer lookup
          </button>
        </nav>
        <div className="sidebar-foot">
          <span className="online-dot" /> Operations workspace
          <small>DEMO DATA · AS OF {formatDate(asOfDate).toUpperCase()}</small>
        </div>
      </aside>

      <main className="main-content">
        <header className="topbar">
          <span>PaperTrail <span className="crumb-separator">/</span> {page === 'orders' ? 'Orders' : page === 'priorities' ? 'Today’s priorities' : 'Customer lookup'}</span>
          <span className="as-of-pill"><span className="online-dot" /> Simulated date: {formatDate(asOfDate)}</span>
        </header>

        {error && <div className="global-alert" role="alert">{error}<button onClick={() => setError('')} aria-label="Dismiss">×</button></div>}

        {page === 'orders' && (
          <section className="page-content">
            <div className="page-heading">
              <div>
                <div className="eyebrow">OPERATIONS OVERVIEW</div>
                <h1>Good morning<span className="heading-period">.</span></h1>
                <p>Here’s the latest across your document orders.</p>
              </div>
              <button className="button button-primary" onClick={() => { setPage('priorities'); setNotice('') }}>
                <span aria-hidden="true">✦</span> Build today’s list
              </button>
            </div>

            <div className="stat-grid">
              <StatCard label="Open orders" value={openCount} note="Currently in progress" icon="▤" />
              <StatCard label="Late" value={lateCount} note="Past target date" icon="↗" tone="danger" />
              <StatCard label="At risk" value={atRiskCount} note="Due within 2 working days" icon="◷" tone="warning" />
              <StatCard label="Delivered" value={orders.length - openCount} note="Completed orders" icon="✓" tone="success" />
            </div>

            <section className="panel orders-panel">
              <div className="panel-heading">
                <div><h2>All orders</h2><p>Review progress and follow up where needed.</p></div>
                <span className="result-count">{visibleOrders.length} orders</span>
              </div>
              <div className="filter-row">
                <label className="filter-control">
                  <span>Stage</span>
                  <select value={stageFilter} onChange={(event) => setStageFilter(event.target.value as 'ALL' | Stage)}>
                    <option value="ALL">All stages</option>
                    <option value="RECEIVED">Received</option>
                    <option value="DOCS_CHECKED">Documents checked</option>
                    <option value="SUBMITTED">Submitted</option>
                    <option value="ISSUED">Issued</option>
                    <option value="DELIVERED">Delivered</option>
                    <option value="ON_HOLD">On hold</option>
                  </select>
                </label>
                <label className="filter-control">
                  <span>Due status</span>
                  <select value={riskFilter} onChange={(event) => setRiskFilter(event.target.value as RiskFilter)}>
                    <option value="all">All due statuses</option>
                    <option value="late">Late</option>
                    <option value="at-risk">At risk</option>
                  </select>
                </label>
                {(stageFilter !== 'ALL' || riskFilter !== 'all') && (
                  <button className="text-button clear-filter" onClick={() => { setStageFilter('ALL'); setRiskFilter('all') }}>
                    Clear filters
                  </button>
                )}
              </div>
              <div className="table-scroll">
                <table className="orders-table">
                  <thead><tr><th>ORDER</th><th>SERVICE</th><th>STAGE</th><th>TARGET DATE</th><th>HEALTH</th><th /></tr></thead>
                  <tbody>
                    {loading ? (
                      <tr><td colSpan={6} className="table-empty">Loading orders…</td></tr>
                    ) : visibleOrders.length === 0 ? (
                      <tr><td colSpan={6} className="table-empty">No orders match these filters.</td></tr>
                    ) : visibleOrders.map((order) => (
                      <tr key={order.reference}>
                        <td>
                          <button className="order-link" onClick={() => void openOrder(order)}>{order.reference}</button>
                          <span className="customer-name">{order.customerName}</span>
                        </td>
                        <td>{SERVICE_LABELS[order.service]}</td>
                        <td><StageBadge stage={order.stage} /></td>
                        <td className={order.risk === 'LATE' ? 'date-late' : ''}>{formatDate(order.dueDate)}</td>
                        <td><RiskBadge risk={order.risk} /></td>
                        <td><button className="row-open" aria-label={`Open ${order.reference}`} onClick={() => void openOrder(order)}>→</button></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="table-footer"><span>Service targets use working days, Monday–Friday.</span><span>Public holidays aren’t included.</span></div>
            </section>
          </section>
        )}

        {page === 'priorities' && (
          <section className="page-content">
            <div className="page-heading">
              <div>
                <div className="eyebrow">PART 2 · DAILY WORK PLAN</div>
                <h1>Pick your next ten<span className="heading-period">.</span></h1>
                <p>Ranked by SLA urgency, then customer need and age.</p>
              </div>
              <div className="date-card"><span>WORKING DATE</span><strong>{formatDate(asOfDate)}</strong></div>
            </div>
            <div className="priority-callout">
              <span className="callout-icon">✦</span>
              <div><strong>{Math.min(priorityOrders.length, 10)} orders to focus on</strong><p>Late orders come first, then held orders that need unblocking, then upcoming targets.</p></div>
            </div>
            <section className="panel priority-panel">
              <div className="panel-heading"><div><h2>Recommended queue</h2><p>Open an order to review its history or update its stage.</p></div><span className="result-count">TOP 10</span></div>
              {loading ? <div className="table-empty">Loading orders…</div> : priorityOrders.length === 0 ? <div className="table-empty">There are no open orders to prioritize.</div> : (
                <div className="priority-list">
                  {priorityOrders.map((order, index) => (
                    <button className="priority-row" key={order.reference} onClick={() => void openOrder(order)}>
                      <span className="priority-number">{String(index + 1).padStart(2, '0')}</span>
                      <span className="priority-main"><strong>{order.reference} <span>{order.customerName}</span></strong><small>{SERVICE_LABELS[order.service]} · {stageLabel(order.stage)}</small></span>
                      <span className="priority-reason">{priorityReason(order, asOfDate)}</span>
                      <RiskBadge risk={order.risk} />
                      <span className="priority-arrow">→</span>
                    </button>
                  ))}
                </div>
              )}
              <div className="table-footer"><span>This is a decision aid, not an automatic assignment.</span><span>Review holds and customer commitments before starting work.</span></div>
            </section>
          </section>
        )}

        {page === 'customer' && (
          <section className="page-content customer-page">
            <div className="page-heading">
              <div><div className="eyebrow">SELF-SERVICE</div><h1>Track an order<span className="heading-period">.</span></h1><p>Enter the details from your order confirmation.</p></div>
            </div>
            <section className="panel lookup-panel">
              <div className="lookup-icon">⌕</div>
              <h2>Where’s my order?</h2>
              <p>Use your order reference and email address to see a customer-friendly update.</p>
              <form className="lookup-form" onSubmit={(event) => void submitCustomerLookup(event)}>
                <label>Order reference<input value={customerReference} onChange={(event) => setCustomerReference(event.target.value)} placeholder="e.g. PT-1001" required autoComplete="off" /></label>
                <label>Email address<input type="email" value={customerEmail} onChange={(event) => setCustomerEmail(event.target.value)} placeholder="you@example.com" required autoComplete="email" /></label>
                <button className="button button-primary" type="submit" disabled={customerBusy}>{customerBusy ? 'Checking…' : 'Check status'} <span aria-hidden="true">→</span></button>
              </form>
              {customerError && <div className="inline-alert" role="alert">{customerError}</div>}
              {customerStatus && (
                <div className="customer-result" aria-live="polite">
                  <div className="result-topline"><span className="eyebrow">ORDER {customerStatus.reference}</span><StageBadge stage={customerStatus.stage} /></div>
                  <h3>Hello, {customerStatus.customerName.split(' ')[0]}.</h3>
                  <p>{customerStatus.message}</p>
                  <div className="target-date"><span>Service target date</span><strong>{formatDate(customerStatus.targetDate)}</strong></div>
                  <small>Target dates are estimates based on working days and exclude public holidays.</small>
                </div>
              )}
            </section>
            <p className="privacy-note">For your privacy, the operations team’s internal notes and hold reasons aren’t shown here.</p>
          </section>
        )}
      </main>

      {selected && (
        <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setSelected(null) }}>
          <section className="detail-modal" role="dialog" aria-modal="true" aria-labelledby="detail-title">
            <div className="modal-header">
              <div><div className="eyebrow">ORDER DETAILS</div><h2 id="detail-title">{selected.reference}</h2></div>
              <button className="icon-button" onClick={() => setSelected(null)} aria-label="Close order details">×</button>
            </div>
            {notice && <div className="inline-success" role="status">{notice}</div>}
            {error && <div className="inline-alert" role="alert">{error}</div>}
            <div className="detail-summary">
              <div><span>CUSTOMER</span><strong>{selected.customerName}</strong><small>{selected.email}</small></div>
              <div><span>SERVICE</span><strong>{SERVICE_LABELS[selected.service]}</strong><small>Target: {formatDate(selected.dueDate)}</small></div>
              <div><span>CURRENT STAGE</span><strong><StageBadge stage={selected.stage} /></strong><small>Since {formatDate(selected.stageSince)}</small></div>
              <div><span>DUE HEALTH</span><strong><RiskBadge risk={selected.risk} /></strong><small>Needed by {selected.neededBy ? formatDate(selected.neededBy) : 'Not specified'}</small></div>
            </div>
            <div className="detail-section">
              <div className="section-title"><h3>Update order</h3><span>Changes are recorded in history.</span></div>
              <label className="actor-field">Your name for the audit log<input value={actor} onChange={(event) => setActor(event.target.value)} placeholder="e.g. Alex Morgan" maxLength={80} /></label>
              {selected.stage === 'DELIVERED' ? (
                <div className="action-note">This order is complete and can’t be changed.</div>
              ) : selected.stage === 'ON_HOLD' ? (
                <div className="action-buttons">
                  <button className="button button-primary" disabled={busy || !actor.trim()} onClick={() => void runOrderAction(() => resumeOrder(selected.reference, actor), 'Order taken off hold.')}>{busy ? 'Saving…' : 'Take off hold'}</button>
                </div>
              ) : showHoldForm ? (
                <form className="hold-form" onSubmit={(event) => {
                  event.preventDefault()
                  void runOrderAction(() => holdOrder(selected.reference, actor, holdReason), 'Order put on hold.')
                }}>
                  <label>Reason for hold<textarea value={holdReason} onChange={(event) => setHoldReason(event.target.value)} maxLength={500} placeholder="What is blocking this order?" required /></label>
                  <div className="action-buttons">
                    <button className="button button-secondary" type="button" disabled={busy} onClick={() => setShowHoldForm(false)}>Cancel</button>
                    <button className="button button-warning" type="submit" disabled={busy || !actor.trim() || !holdReason.trim()}>{busy ? 'Saving…' : 'Confirm hold'}</button>
                  </div>
                </form>
              ) : (
                <div className="action-buttons">
                  <button className="button button-primary" disabled={busy || !actor.trim()} onClick={() => void runOrderAction(() => advanceOrder(selected.reference, actor), 'Order moved to its next stage.')}>{busy ? 'Saving…' : `Move to ${stageLabel(nextStage(selected.stage))}`}</button>
                  <button className="button button-secondary" disabled={busy} onClick={() => setShowHoldForm(true)}>Put on hold</button>
                </div>
              )}
            </div>
            <div className="detail-section history-section">
              <div className="section-title"><h3>Order history</h3><span>{history.length} recorded changes</span></div>
              {detailLoading ? <p className="history-empty">Loading history…</p> : history.length === 0 ? (
                <p className="history-empty">No changes have been recorded since this sample order was imported.</p>
              ) : (
                <ol className="history-list">
                  {history.map((entry) => (
                    <li key={entry.id}>
                      <span className="history-dot" />
                      <div><strong>{stageLabel(entry.to_stage)}</strong><p>{entry.note}</p><small>{entry.actor} · {formatTimestamp(entry.created_at)}</small></div>
                    </li>
                  ))}
                </ol>
              )}
            </div>
          </section>
        </div>
      )}
    </div>
  )
}

function StatCard({ label, value, note, icon, tone = 'neutral' }: { label: string; value: number; note: string; icon: string; tone?: string }) {
  return <div className="stat-card"><div className="stat-card-top"><span>{label}</span><span className={`stat-icon ${tone}`}>{icon}</span></div><strong>{value.toString().padStart(2, '0')}</strong><small>{note}</small></div>
}

function StageBadge({ stage }: { stage: Stage }) {
  return <span className={`stage-badge stage-${stage.toLowerCase().replace('_', '-')}`}>{stageLabel(stage)}</span>
}

export default App
