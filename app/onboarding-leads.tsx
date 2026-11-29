'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Mail, MessageCircle, Phone, RefreshCcw, X } from 'lucide-react';

type Api = <T>(path: string, init?: RequestInit) => Promise<T>;

type LeadStatus = 'in_progress' | 'submitted' | 'converted' | 'contacted' | 'not_interested';

type Lead = {
  id: number;
  lead_session_id: string;
  contact_name?: string | null;
  email?: string | null;
  phone?: string | null;
  cafe_name?: string | null;
  city?: string | null;
  last_step_index: number;
  last_step_name?: string | null;
  max_step_reached: number;
  total_steps: number;
  status: LeadStatus;
  utm_source?: string | null;
  utm_medium?: string | null;
  utm_campaign?: string | null;
  referrer?: string | null;
  vendor_id?: number | null;
  contacted_at?: string | null;
  submitted_at?: string | null;
  created_at: string;
  updated_at: string;
};

type LeadDetail = Lead & { fields?: Record<string, unknown>; notes?: string; user_agent?: string | null };

type Summary = { by_max_step: Array<{ step: number; count: number }>; by_status: Partial<Record<LeadStatus, number>>; total: number };

type ListResponse = { leads: Lead[]; total: number; page: number; per_page: number; summary: Summary };

// Steps of the self-onboarding form (hash-self-onboarding app/page.tsx). Index 4 is the success screen.
const STEP_LABELS = ['Contact & email OTP', 'Cafe identity', 'Inventory & hours', 'Amenities & documents', 'Submitted'];

const STATUS_OPTIONS: Array<{ value: LeadStatus; label: string; tone: string }> = [
  { value: 'in_progress', label: 'In progress', tone: 'warn' },
  { value: 'contacted', label: 'Contacted', tone: 'neutral' },
  { value: 'submitted', label: 'Submitted', tone: 'good' },
  { value: 'converted', label: 'Converted', tone: 'good' },
  { value: 'not_interested', label: 'Not interested', tone: 'bad' },
];

const PER_PAGE = 50;

function statusMeta(status: string) {
  return STATUS_OPTIONS.find((option) => option.value === status) || { value: status, label: status, tone: 'neutral' };
}

function relativeTime(value?: string | null) {
  if (!value) return '—';
  const time = new Date(value).getTime();
  if (Number.isNaN(time)) return '—';
  const seconds = Math.round((Date.now() - time) / 1000);
  if (seconds < 60) return 'just now';
  const units: Array<[number, string]> = [[60, 'min'], [60, 'h'], [24, 'd'], [30, 'mo'], [12, 'y']];
  let amount = seconds;
  let label = 's';
  for (const [size, name] of units) {
    if (amount < size) break;
    amount = Math.floor(amount / size);
    label = name;
  }
  return `${amount}${label === 'min' ? ' min' : label} ago`;
}

function fullTime(value?: string | null) {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString();
}

function whatsappUrl(phone: string) {
  const digits = phone.replace(/\D/g, '');
  const international = digits.length === 10 ? `91${digits}` : digits;
  return `https://wa.me/${international}`;
}

function referrerDomain(referrer?: string | null) {
  if (!referrer) return '';
  try {
    return new URL(referrer).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

function sourceLabel(lead: Lead) {
  return lead.utm_source || referrerDomain(lead.referrer) || 'Direct';
}

function stepLabel(index: number) {
  return STEP_LABELS[index] || `Step ${index + 1}`;
}

function Progress({ lead }: { lead: Lead }) {
  const total = Math.max(1, lead.total_steps || STEP_LABELS.length);
  const reached = Math.min(total, lead.max_step_reached + 1);
  return (
    <div className="lead-progress" title={`Furthest step: ${stepLabel(lead.max_step_reached)}`}>
      <div className="lead-progress-bar" aria-hidden="true">
        {Array.from({ length: total }, (_, index) => <i key={index} className={index < reached ? 'on' : ''} />)}
      </div>
      <span>{reached}/{total} · {stepLabel(lead.max_step_reached)}</span>
    </div>
  );
}

function StatusPill({ status }: { status: string }) {
  const meta = statusMeta(status);
  return <span className={`status-pill ${meta.tone}`}>{meta.label}</span>;
}

function ContactLinks({ lead, stop = true }: { lead: Lead; stop?: boolean }) {
  const onClick = stop ? (event: React.MouseEvent) => event.stopPropagation() : undefined;
  return (
    <div className="lead-contact-links">
      {lead.phone ? (
        <>
          <a href={`tel:${lead.phone}`} onClick={onClick}><Phone size={13} /> {lead.phone}</a>
          <a href={whatsappUrl(lead.phone)} target="_blank" rel="noopener noreferrer" onClick={onClick} aria-label={`WhatsApp ${lead.contact_name || lead.phone}`}>
            <MessageCircle size={13} /> WhatsApp
          </a>
        </>
      ) : <span className="lead-muted">No phone</span>}
    </div>
  );
}

function FunnelSummary({ summary }: { summary?: Summary }) {
  if (!summary) return null;
  const counts = new Map(summary.by_max_step.map((row) => [row.step, row.count]));
  const total = summary.total || 0;
  const reached = STEP_LABELS.map((label, step) => {
    let count = 0;
    counts.forEach((value, key) => { if (key >= step) count += value; });
    return { label, count };
  });
  const converted = summary.by_status.converted || 0;
  const rows = [...reached, { label: 'Converted', count: converted }];
  return (
    <section className="e2e-card leads-funnel" aria-label="Onboarding funnel">
      <div className="leads-funnel-head">
        <h2>Funnel</h2>
        <span>{total} lead{total === 1 ? '' : 's'} in range · furthest step reached</span>
      </div>
      <div className="leads-funnel-rows">
        {rows.map((row) => {
          const share = total ? Math.round((row.count / total) * 100) : 0;
          return (
            <div className="leads-funnel-row" key={row.label}>
              <span>{row.label}</span>
              <div className="leads-funnel-track"><i style={{ width: `${share}%` }} /></div>
              <strong>{row.count}</strong>
              <small>{share}%</small>
            </div>
          );
        })}
      </div>
    </section>
  );
}

function fieldValue(value: unknown): string {
  if (value === null || value === undefined || value === '') return '—';
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (Array.isArray(value)) return value.length ? value.map((item) => String(item).replace(/_/g, ' ')).join(', ') : '—';
  if (typeof value === 'object') {
    return Object.entries(value as Record<string, unknown>)
      .map(([key, item]) => `${key.replace(/_/g, ' ')}: ${typeof item === 'object' && item ? Object.entries(item as Record<string, unknown>).map(([k, v]) => `${k.replace(/_/g, ' ')} ${String(v)}`).join(', ') : fieldValue(item)}`)
      .join(' · ') || '—';
  }
  return String(value);
}

const FIELD_LABELS: Record<string, string> = {
  email_verified: 'Email verified',
  address_line_1: 'Address',
  state: 'State',
  pincode: 'Pincode',
  country: 'Country',
  latitude: 'Latitude',
  longitude: 'Longitude',
  google_place_id: 'Google place ID',
  website: 'Website',
  inventory: 'Consoles',
  open_days: 'Open days / week',
  amenities: 'Amenities',
  business_registration_type: 'Registration type',
  owner_proof_type: 'Owner ID type',
  has_business_registration_number: 'Registration number entered',
  has_owner_proof_number: 'Owner ID number entered',
  has_tax_id: 'GST / tax ID entered',
  documents_attached: 'Documents attached',
  notes: 'Owner notes',
};

function LeadDrawer({ api, leadId, onClose, onSaved }: { api: Api; leadId: number; onClose: () => void; onSaved: (lead: Lead) => void }) {
  const [lead, setLead] = useState<LeadDetail | null>(null);
  const [error, setError] = useState('');
  const [notes, setNotes] = useState('');
  const [status, setStatus] = useState<LeadStatus>('in_progress');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    let alive = true;
    setLead(null);
    setError('');
    api<{ lead: LeadDetail }>(`admin/onboarding-leads/${leadId}`)
      .then((result) => {
        if (!alive) return;
        setLead(result.lead);
        setNotes(result.lead.notes || '');
        setStatus(result.lead.status);
      })
      .catch((e) => alive && setError(e instanceof Error ? e.message : 'Could not load lead.'));
    return () => { alive = false; };
  }, [api, leadId]);

  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  async function save(patch: { status?: LeadStatus; notes?: string }) {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const result = await api<{ lead: LeadDetail }>(`admin/onboarding-leads/${leadId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      });
      setLead(result.lead);
      setStatus(result.lead.status);
      setNotes(result.lead.notes || '');
      setMessage('Saved.');
      onSaved(result.lead);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Save failed.');
    } finally {
      setBusy(false);
    }
  }

  const fields = lead?.fields || {};
  const dirty = Boolean(lead) && (notes !== (lead?.notes || '') || status !== lead?.status);
  const otherFieldKeys = Object.keys(fields).filter((key) => !(key in FIELD_LABELS));

  return (
    <div className="modal-backdrop leads-drawer-backdrop" onClick={onClose}>
      <aside className="leads-drawer" role="dialog" aria-modal="true" aria-labelledby="lead-drawer-title" onClick={(event) => event.stopPropagation()}>
        <div className="modal-head">
          <div>
            <h2 id="lead-drawer-title">{lead?.contact_name || lead?.email || lead?.phone || 'Lead'}</h2>
            {lead && <p className="leads-drawer-sub">{lead.cafe_name || 'Cafe name not entered'}{lead.city ? ` · ${lead.city}` : ''}</p>}
          </div>
          <button ref={closeRef} type="button" className="icon-button" onClick={onClose} aria-label="Close lead details"><X size={18} /></button>
        </div>

        {error && <div role="alert" className="action-notice bad">{error}</div>}
        {!lead && !error && <p className="lead-muted">Loading lead…</p>}

        {lead && (
          <div className="leads-drawer-body">
            <div className="inline-actions">
              <StatusPill status={lead.status} />
              <Progress lead={lead} />
            </div>

            <section className="leads-drawer-section">
              <h3>Contact</h3>
              <dl className="leads-dl">
                <dt>Name</dt><dd>{lead.contact_name || '—'}</dd>
                <dt>Phone</dt><dd><ContactLinks lead={lead} stop={false} /></dd>
                <dt>Email</dt><dd>{lead.email ? <a href={`mailto:${lead.email}`}><Mail size={13} /> {lead.email}</a> : '—'}</dd>
                <dt>Cafe</dt><dd>{lead.cafe_name || '—'}</dd>
                <dt>City</dt><dd>{lead.city || '—'}</dd>
                {lead.vendor_id ? <><dt>Vendor ID</dt><dd>#{lead.vendor_id}</dd></> : null}
              </dl>
            </section>

            <section className="leads-drawer-section">
              <h3>Captured form details</h3>
              <dl className="leads-dl">
                {Object.entries(FIELD_LABELS).filter(([key]) => key in fields).map(([key, label]) => (
                  <FragmentRow key={key} label={label} value={fieldValue(fields[key])} />
                ))}
                {otherFieldKeys.map((key) => <FragmentRow key={key} label={key.replace(/_/g, ' ')} value={fieldValue(fields[key])} />)}
                <FragmentRow label="Last step" value={stepLabel(lead.last_step_index)} />
              </dl>
              <p className="lead-muted">ID, GST and bank numbers, OTPs and documents are never stored; only whether they were entered.</p>
            </section>

            <section className="leads-drawer-section">
              <h3>Timeline</h3>
              <ol className="leads-timeline">
                <li><strong>Started</strong><span>{fullTime(lead.created_at)}</span></li>
                <li><strong>Last activity</strong><span>{fullTime(lead.updated_at)}</span></li>
                {lead.contacted_at && <li><strong>Contacted</strong><span>{fullTime(lead.contacted_at)}</span></li>}
                {lead.submitted_at && <li><strong>Submitted</strong><span>{fullTime(lead.submitted_at)}</span></li>}
              </ol>
            </section>

            <section className="leads-drawer-section">
              <h3>Source</h3>
              <dl className="leads-dl">
                <FragmentRow label="UTM source" value={lead.utm_source || '—'} />
                <FragmentRow label="UTM medium" value={lead.utm_medium || '—'} />
                <FragmentRow label="UTM campaign" value={lead.utm_campaign || '—'} />
                <FragmentRow label="Referrer" value={lead.referrer || 'Direct'} />
                <FragmentRow label="Device" value={lead.user_agent || '—'} />
              </dl>
            </section>

            <form className="leads-drawer-section" onSubmit={(event) => { event.preventDefault(); void save({ status, notes }); }}>
              <h3>Follow-up</h3>
              <div className="form-grid-compact two">
                <label>Status
                  <select value={status} onChange={(event) => setStatus(event.target.value as LeadStatus)} disabled={busy}>
                    {STATUS_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                  </select>
                </label>
              </div>
              <label className="leads-notes">Team notes
                <textarea value={notes} maxLength={5000} rows={5} disabled={busy} onChange={(event) => setNotes(event.target.value)} placeholder="Call outcome, next step, best time to call…" />
              </label>
              {message && !dirty && <div role="status" className="action-notice">{message}</div>}
              <div className="inline-actions">
                {lead.status !== 'contacted' && (
                  <button type="button" disabled={busy} onClick={() => void save({ status: 'contacted', notes })}>Mark contacted</button>
                )}
                <button type="submit" className="action-button primary" disabled={busy || !dirty}>{busy ? 'Saving…' : 'Save'}</button>
              </div>
            </form>
          </div>
        )}
      </aside>
    </div>
  );
}

function FragmentRow({ label, value }: { label: string; value: string }) {
  return <><dt>{label}</dt><dd>{value}</dd></>;
}

export default function OnboardingLeadsPage({ api }: { api: Api }) {
  const [filters, setFilters] = useState({ status: '', step: '', date_from: '', date_to: '', search: '' });
  const [searchInput, setSearchInput] = useState('');
  const [page, setPage] = useState(1);
  const [data, setData] = useState<ListResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [openId, setOpenId] = useState<number | null>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setFilters((prev) => (prev.search === searchInput.trim() ? prev : { ...prev, search: searchInput.trim() }));
      setPage(1);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const query = useMemo(() => {
    const params = new URLSearchParams({ page: String(page), per_page: String(PER_PAGE) });
    Object.entries(filters).forEach(([key, value]) => { if (value) params.set(key, value); });
    return params.toString();
  }, [filters, page]);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      setData(await api<ListResponse>(`admin/onboarding-leads?${query}`));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load onboarding leads.');
    } finally {
      setLoading(false);
    }
  }, [api, query]);

  useEffect(() => { void load(); }, [load]);

  function setFilter(key: keyof typeof filters, value: string) {
    setFilters((prev) => ({ ...prev, [key]: value }));
    setPage(1);
  }

  const onSaved = useCallback((lead: Lead) => {
    setData((prev) => prev ? { ...prev, leads: prev.leads.map((row) => row.id === lead.id ? { ...row, ...lead } : row) } : prev);
  }, []);
  const closeDrawer = useCallback(() => setOpenId(null), []);

  const leads = data?.leads || [];
  const totalPages = data ? Math.max(1, Math.ceil(data.total / PER_PAGE)) : 1;
  const hasFilters = Object.values(filters).some(Boolean);

  return (
    <section className="page-stack leads-page">
      <div className="hero-row compact-hero">
        <div>
          <h1>Onboarding leads</h1>
          <p>Cafe owners who started self-onboarding, including partly filled forms. Follow up to help them finish.</p>
        </div>
        <button type="button" className="icon-button" onClick={() => void load()} title="Refresh leads" aria-label="Refresh leads">
          <RefreshCcw size={18} className={loading ? 'spin' : ''} />
        </button>
      </div>

      <FunnelSummary summary={data?.summary} />

      <div className="leads-filters" role="search">
        <label>Search
          <input value={searchInput} onChange={(event) => setSearchInput(event.target.value)} placeholder="Name, phone, email, cafe or city" />
        </label>
        <label>Status
          <select value={filters.status} onChange={(event) => setFilter('status', event.target.value)}>
            <option value="">All statuses</option>
            {STATUS_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
          </select>
        </label>
        <label>Furthest step
          <select value={filters.step} onChange={(event) => setFilter('step', event.target.value)}>
            <option value="">All steps</option>
            {STEP_LABELS.map((label, index) => <option key={label} value={index}>{index + 1}. {label}</option>)}
          </select>
        </label>
        <label>Started from
          <input type="date" value={filters.date_from} max={filters.date_to || undefined} onChange={(event) => setFilter('date_from', event.target.value)} />
        </label>
        <label>Started to
          <input type="date" value={filters.date_to} min={filters.date_from || undefined} onChange={(event) => setFilter('date_to', event.target.value)} />
        </label>
        {hasFilters && (
          <button type="button" className="leads-clear" onClick={() => { setSearchInput(''); setFilters({ status: '', step: '', date_from: '', date_to: '', search: '' }); setPage(1); }}>
            Clear filters
          </button>
        )}
      </div>

      {error && <div role="alert" className="action-notice bad">{error}{/not exist|relation/i.test(error) ? ' — apply the onboarding_leads migration in hfg-onboard.' : ''}</div>}

      <div className="ops-table leads-table">
        <div className="ops-head">
          <span>Name</span><span>Cafe</span><span>Phone</span><span>Email</span><span>City</span><span>Progress</span><span>Status</span><span>Last activity</span><span>Source</span>
        </div>
        {leads.map((lead) => (
          <div className="ops-row" key={lead.id} onClick={() => setOpenId(lead.id)}>
            <button type="button" className="leads-name" onClick={(event) => { event.stopPropagation(); setOpenId(lead.id); }}>
              {lead.contact_name || <span className="lead-muted">No name</span>}
            </button>
            <span>{lead.cafe_name || <span className="lead-muted">—</span>}</span>
            <ContactLinks lead={lead} />
            <span>{lead.email ? <a href={`mailto:${lead.email}`} onClick={(event) => event.stopPropagation()}>{lead.email}</a> : <span className="lead-muted">—</span>}</span>
            <span>{lead.city || <span className="lead-muted">—</span>}</span>
            <Progress lead={lead} />
            <StatusPill status={lead.status} />
            <span title={fullTime(lead.updated_at)}>{relativeTime(lead.updated_at)}</span>
            <span className="leads-source">{sourceLabel(lead)}</span>
          </div>
        ))}
        {!loading && !error && leads.length === 0 && (
          <div className="leads-empty">{hasFilters ? 'No leads match these filters.' : 'No onboarding leads yet. Leads appear once an owner enters a name, phone or email on onboard.hashforgamers.com.'}</div>
        )}
        {loading && leads.length === 0 && <div className="leads-empty">Loading leads…</div>}
      </div>

      {data && data.total > PER_PAGE && (
        <div className="inline-actions leads-pagination">
          <button type="button" disabled={page <= 1 || loading} onClick={() => setPage((p) => p - 1)}>Previous</button>
          <span>Page {page} of {totalPages} · {data.total} leads</span>
          <button type="button" disabled={page >= totalPages || loading} onClick={() => setPage((p) => p + 1)}>Next</button>
        </div>
      )}

      {openId !== null && <LeadDrawer api={api} leadId={openId} onClose={closeDrawer} onSaved={onSaved} />}
    </section>
  );
}
