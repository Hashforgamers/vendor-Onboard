'use client';

/* The first Marketplace page: where every order is, what waits for Hash, and the money. Same order steps as the partner workspace. */

import { useCallback, useEffect, useState } from 'react';
import { ArrowRight, ExternalLink, RefreshCcw } from 'lucide-react';
import { classNames } from '../lib';
import { marketplaceRequest } from '../marketplace-api';
import { PARTNER_CONSOLE_URL } from '../marketplace-partners';
import type { SectionProps } from '../shell';
import { EmptyState, Notice, PageHeader, Pill, SkeletonRows, errorText, formatDate } from '../ui';
import { OrderDrawer, Thumb } from './marketplace-orders';
import { PIPELINE, itemSummary, stageOf, type OrderRow, type Pipeline } from './marketplace-orders-lib';
import { money } from './marketplace-reports-lib';
import { waitingForHash, type MarketWork } from './overview-lib';

type Overview = { steps: Pipeline; todo: MarketWork; totals: { partners: number; products_live: number; month_sales_paise: number; month_orders: number }; orders: OrderRow[] };
const rupees = (paise: number) => `₹${Math.round(paise / 100).toLocaleString('en-IN')}`;

export default function MarketOverview({ navigate }: SectionProps) {
  const [data, setData] = useState<Overview | null>(null);
  const [loading, setLoading] = useState(true); const [error, setError] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const next = await marketplaceRequest<Partial<Overview>>('orders?view=overview');
      // An older backend answers with the plain order list.
      if (!next.steps || !next.todo || !next.totals) throw new Error('The marketplace backend does not have this page yet. Deploy hash-medusa first.');
      setData(next as Overview);
    } catch (e) { setError(errorText(e, 'Could not load the marketplace.')); } finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  const close = useCallback(() => setOpen(null), []);
  const refresh = useCallback(() => { void load(); }, [load]);
  const todo = data ? waitingForHash(null, null, data.todo) : [];

  return (
    <div className="cx-stack">
      <PageHeader title="Marketplace" actions={<>
        <button className="cx-button ghost" disabled={loading} onClick={refresh}><RefreshCcw size={15} className={loading ? 'spin' : ''} /> Refresh</button>
        <a className="cx-button" href={PARTNER_CONSOLE_URL} target="_blank" rel="noreferrer"><ExternalLink size={14} /> Partner workspace</a>
      </>} />
      <Notice tone="bad" onClose={() => setError('')}>{error}</Notice>

      <nav className="mk-pipeline" aria-label="Orders by step">
        {PIPELINE.map((step) => {
          const total = data?.steps[step.id];
          return (
            <button type="button" key={step.id} className={classNames(step.id === 'new' && total?.count ? 'act' : '', total && !total.count ? 'zero' : '')} onClick={() => navigate('marketplace-orders', { tab: step.id })}>
              <strong>{total ? total.count.toLocaleString('en-IN') : '–'}</strong><span>{step.label}</span><small>{total?.count ? rupees(total.inr_paise) : ''}</small>
            </button>
          );
        })}
      </nav>

      {!data ? (error ? null : <section className="cx-card flush"><SkeletonRows rows={5} columns={4} /></section>) : (
        <div className="cx-grid two-one mk-top">
          <div className="cx-stack">
            <section className="cx-card">
              <div className="cx-card-head"><h2>Waiting for Hash</h2></div>
              {todo.length ? <div className="overview-waiting">{todo.map((item) => (
                <button type="button" key={item.label} onClick={() => navigate(item.page, item.tab ? { tab: item.tab } : undefined)}>
                  <b className={item.urgent ? 'bad' : ''}>{item.count}</b><span>{item.label}{item.amount ? <small>{item.amount}</small> : null}</span><ArrowRight size={15} />
                </button>))}</div> : <p className="cx-muted">Nothing is waiting for you.</p>}
            </section>
            <section className="cx-card flush">
              <div className="cx-card-head padded"><h2>Latest orders</h2><button className="cx-link" onClick={() => navigate('marketplace-orders')}>All orders <ArrowRight size={14} /></button></div>
              <div className="cx-table">
                {data.orders.map((o) => (
                  <button type="button" className="cx-tr cols-mk-latest" key={o.order_id} onClick={() => setOpen(o.order_id)}>
                    <span className="cx-cell-main with-avatar"><Thumb src={o.items?.[0]?.thumbnail} /><span><strong>#{o.display_id ?? o.order_id}<em>{itemSummary(o.items)}</em></strong><small>{o.vendor_name}, {formatDate(o.placed_at, true)}</small></span></span>
                    <span className="mk-right"><Pill tone={stageOf(o.stage).tone}>{stageOf(o.stage, o.step).label}</Pill></span>
                    <span className="mk-right"><strong>{money(o.total_paise, o.currency_code)}</strong></span>
                  </button>))}
                {!data.orders.length ? <EmptyState title="No orders yet">Orders appear here as soon as a customer places one.</EmptyState> : null}
              </div>
            </section>
          </div>
          <div className="cx-stack">
            <section className="cx-card">
              <div className="cx-card-head"><h2>This month</h2></div>
              <div className="mk-money"><strong>{rupees(data.totals.month_sales_paise)}</strong><p className="cx-muted">Paid by customers on {data.totals.month_orders.toLocaleString('en-IN')} {data.totals.month_orders === 1 ? 'order' : 'orders'}, after refunds</p></div>
              <dl className="mr-lines">
                <div className="total"><dt>Partner payouts ready to send</dt><dd>{rupees(data.todo.payouts_ready.amount_minor)}</dd></div>
                <div><dt>Active partners</dt><dd>{data.totals.partners}</dd></div>
                <div><dt>Products live</dt><dd>{data.totals.products_live}</dd></div>
              </dl>
              <button className="cx-link" onClick={() => navigate('marketplace-reports')}>Open reports <ArrowRight size={14} /></button>
            </section>
            <section className="cx-card">
              <div className="cx-card-head"><div><h2>Store setup</h2><p>Payment keys, currencies, payout plans and the Delhivery token are changed in the partner workspace, signed in as Hash.</p></div></div>
              <a className="cx-link" href={PARTNER_CONSOLE_URL} target="_blank" rel="noreferrer">Open store setup <ExternalLink size={13} /></a>
            </section>
          </div>
        </div>
      )}
      {open ? <OrderDrawer key={open} orderId={open} onClose={close} onChanged={refresh} /> : null}
    </div>
  );
}
