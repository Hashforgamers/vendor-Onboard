'use client';

import type { SectionProps } from '../shell';
import { Drawer, Pill, Tabs, useMember } from '../ui';
import { VendorActivity, VendorFollowups } from './cafe-followups';
import CafeBookings from './cafe-bookings';
import CafeDataReset from './cafe-data-reset';
import CafeDevices from './cafe-devices';
import NextCharge from './next-charge';
import WhatsAppCreditsCard from './whatsapp-credits';
import { DocumentPreview, documentFileUrl, latestDocuments } from './verification';

import { useCallback, useEffect, useState } from 'react';
import { Trash2 } from 'lucide-react';
import { PlanModel, VendorRow, VendorDetail, BookingQueueRow, apiRequest, cafeLabel, registeredName, optionalApiRequest, todayIso, dateInputValue, addDaysIso, classNames, normalizePlanModel, statusTone } from '../lib';

type CafeDetailTab = 'profile' | 'documents' | 'followups' | 'operations' | 'devices' | 'team' | 'plan' | 'bookings' | 'notices' | 'activity';

export default function VendorDetailModal({ vendor: row, onClose, onChanged, navigate, initialTab = 'profile' }: {
  vendor: { vendor_id: number } & Partial<VendorRow>;
  onClose: () => void;
  onChanged: () => void;
  navigate?: SectionProps['navigate'];
  initialTab?: CafeDetailTab;
}) {
  const vendor = { cafe_name: 'Loading…', owner_name: '', status: 'pending_verification', ...row } as VendorRow;
  const { can } = useMember();
  const [detail, setDetail] = useState<VendorDetail | null>(null);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [pin, setPin] = useState('');
  const [password, setPassword] = useState('');
  const [staffName, setStaffName] = useState('');
  const [ownerMessage, setOwnerMessage] = useState('');
  const [bookingQueue, setBookingQueue] = useState<BookingQueueRow[]>([]);
  const [activeTab, setActiveTab] = useState<CafeDetailTab>(initialTab);
  const [previewType, setPreviewType] = useState<string | null>(null);
  const [plans, setPlans] = useState<PlanModel[]>([]);
  const [promotionPlan, setPromotionPlan] = useState('early_onboard');
  const [manualPlan, setManualPlan] = useState(vendor.subscription?.package?.code || 'early_onboard');
  const [manualStart, setManualStart] = useState(todayIso());
  const [manualEnd, setManualEnd] = useState(addDaysIso(30));
  const [manualAmount, setManualAmount] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [data, queueData] = await Promise.all([
        apiRequest<{ vendor: VendorDetail }>(`admin/vendors/${vendor.vendor_id}`),
        optionalApiRequest<{ queue?: BookingQueueRow[] }>(`admin/vendors/${vendor.vendor_id}/booking-queue`, { queue: [] }),
      ]);
      setDetail(data.vendor);
      setBookingQueue(queueData.queue || []);
    } catch (e) {
      setDetail(null);
      setError(e instanceof Error ? e.message : 'Unable to load live cafe details.');
    } finally {
      setLoading(false);
    }
  }, [vendor.vendor_id]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    apiRequest<{ models?: PlanModel[] }>('admin/subscription-models').then((d) => setPlans((d.models || []).map(normalizePlanModel))).catch(() => setPlans([]));
  }, []);

  const canWrite = can('cafes.write');
  /** `fn` may return its own message, for example the new PIN. */
  const runAction = async (label: string, fn: () => Promise<void | string>) => {
    setError('');
    setMessage('');
    setBusy(true);
    try {
      setMessage((await fn()) || label);
      await load();
      onChanged();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Action failed.');
    } finally {
      setBusy(false);
    }
  };
  const confirmAndRun = (prompt: string, label: string, fn: () => Promise<void | string>) => {
    if (window.confirm(prompt)) void runAction(label, fn);
  };
  // The cafe is gone afterwards, so there is nothing left to reload here.
  const deboard = async () => {
    if (!window.confirm('Deboard this cafe? This action removes its vendor record and cannot be undone.')) return;
    setError(''); setBusy(true);
    try { await apiRequest(`admin/vendors/${vendor.vendor_id}`, { method: 'DELETE' }); onChanged(); onClose(); }
    catch (e) { setError(e instanceof Error ? e.message : 'Could not deboard this cafe.'); setBusy(false); }
  };

  const planName = (code: string) => plans.find((plan) => plan.code === code)?.name || (code === 'early_onboard' ? 'Early Onboard' : code.replaceAll('_', ' '));
  // Plans on sale, plus the free early-onboard offer. The full list also has the cafe's own plan and older ones.
  const soldCodes = ['early_onboard', ...plans.filter((plan) => plan.enabled && !plan.legacy && plan.code !== 'early_onboard').map((plan) => plan.code)];
  const planCodes = [...new Set([...soldCodes, ...plans.filter((plan) => plan.enabled).map((plan) => plan.code), manualPlan])];

  const applyManualPlan = () => {
    const body = {
      package_code: manualPlan,
      immediate: true,
      unit_amount: Number(manualAmount || 0),
      period_start: manualStart,
      period_end: manualEnd,
    };
    confirmAndRun(
      `Apply ${planName(manualPlan)} from ${manualStart} to ${manualEnd}?`,
      `Plan changed to ${planName(manualPlan)}.`,
      () => apiRequest(`admin/vendors/${vendor.vendor_id}/subscriptions/change`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      }).then(() => undefined)
    );
  };

  const waiting = (entry: BookingQueueRow) => ['queued', 'started'].includes(entry.status);
  // Everyone still in the queue, then the last few that are done.
  const queueRows = [...bookingQueue.filter(waiting), ...bookingQueue.filter((entry) => !waiting(entry)).slice(0, 6)];
  const docs = detail?.documents || [];
  const currentDocs = latestDocuments(docs).filter((d) => d.doc);
  const verifiedDocs = currentDocs.filter((d) => d.doc?.status === 'verified').length;
  const contact = detail?.contact;
  const address = detail?.address;
  const activeSubscription = detail?.subscriptions?.find((subscription) => subscription.is_active) || detail?.subscriptions?.[0];
  const currentPlanName = activeSubscription?.package?.name || vendor.subscription?.package?.name || 'No plan';
  const currentPlanStatus = activeSubscription?.is_active ? 'active now' : (activeSubscription?.status || vendor.subscription?.status || 'unknown');
  const currentPlanSource = activeSubscription?.set_by_super_admin || vendor.subscription?.set_by_super_admin ? 'Super admin' : null;
  const names = detail || vendor;
  const name = cafeLabel(names, vendor.cafe_name);
  const registered = registeredName(names);
  const fullAddress = [address?.addressLine1, address?.addressLine2, address?.state, address?.pincode, address?.country]
    .filter(Boolean)
    .join(', ') || 'Address not provided';
  const tabs: Array<{ id: CafeDetailTab; label: string }> = [
    { id: 'profile', label: 'Cafe profile' },
    { id: 'documents', label: `Documents ${verifiedDocs}/4` },
    { id: 'followups', label: 'Follow-ups' },
    { id: 'operations', label: 'Operations' },
    { id: 'devices', label: 'Devices' },
    { id: 'team', label: 'Team' },
    { id: 'plan', label: 'Plan' },
    { id: 'bookings', label: 'Bookings' },
    ...(canWrite ? [{ id: 'notices' as const, label: 'Messages' }] : []),
    { id: 'activity', label: 'Activity' },
  ];

  return (
    <Drawer
      width={880}
      title={name}
      subtitle={<>Cafe #{vendor.vendor_id} · {registered ? <>Registered as {registered} · </> : null}{detail?.owner_name || vendor.owner_name || 'Owner not set'} · <Pill tone={statusTone(detail?.status || vendor.status)}>{(detail?.status || vendor.status).replaceAll('_', ' ')}</Pill></>}
      onClose={onClose}
      actions={navigate ? <button type="button" className="cx-button small ghost" onClick={() => navigate('approval', { vendorId: vendor.vendor_id })}>Review documents</button> : null}
    >
        {loading ? <div className="action-notice">Loading cafe details…</div> : null}
        {message ? <div className="action-notice good">{message}</div> : null}
        {error ? <div className="action-notice bad">{error}</div> : null}
        {!canWrite && !(activeTab === 'plan' && can('money.write')) ? <div className="action-notice">Your role can view this cafe. Changes need an Operations, Admin or Owner account.</div> : null}

        <Tabs value={activeTab} onChange={setActiveTab} tabs={tabs} />

        <div className="detail-tab-content">
          {activeTab === 'profile' ? <section className="profile-card">
            <div className="profile-summary">
              <span className="initials">{name.split(/\s+/).slice(0, 2).map((part) => part[0]).join('').toUpperCase()}</span>
              <div><h3>{name}</h3><p>{detail?.description || 'Cafe profile and owner contact record.'}</p></div>
              <span className={classNames('status-pill', statusTone(detail?.status || vendor.status))}>{(detail?.status || vendor.status).replaceAll('_', ' ')}</span>
            </div>
            <div className="profile-details-grid">
              <div><span>Display name</span><strong>{names.display_name?.trim() || <em className="muted-value">Not set · uses the registered name</em>}</strong></div>
              <div><span>Registered name</span><strong>{detail?.cafe_name || vendor.cafe_name}</strong></div>
              <div><span>Owner</span><strong>{detail?.owner_name || vendor.owner_name || 'Not provided'}</strong></div>
              <div><span>Contact number</span><strong>{contact?.phone || vendor.phone || 'Not provided'}</strong></div>
              <div><span>Contact email</span><strong>{contact?.email || detail?.account_email || vendor.email || 'Not provided'}</strong></div>
              <div><span>Account email</span><strong>{detail?.account_email || vendor.email || 'Not provided'}</strong></div>
              <div className="wide"><span>Address</span><strong>{fullAddress}</strong></div>
            </div>
          </section> : null}

          {activeTab === 'operations' ? <section className="e2e-card">
            <h3>Status</h3>
            <p>{detail?.status || vendor.status}</p>
            {canWrite ? <div className="inline-actions">
              <button disabled={busy || currentDocs.length < 1 || verifiedDocs !== currentDocs.length} onClick={() => confirmAndRun('Activate this cafe? All documents must be verified.', 'Cafe activated.', () => apiRequest(`admin/vendors/${vendor.vendor_id}/status`, {
                method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status: 'active' }),
              }).then(() => undefined))}>Activate</button>
              <button disabled={busy} onClick={() => confirmAndRun('Suspend this cafe? Access may be interrupted immediately.', 'Cafe suspended.', () => apiRequest(`admin/vendors/${vendor.vendor_id}/status`, {
                method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status: 'suspended' }),
              }).then(() => undefined))}>Suspend</button>
              {can('cafes.delete') ? <button className="danger" disabled={busy} onClick={() => void deboard()}><Trash2 size={14} /> Deboard</button> : null}
            </div> : null}
          </section> : null}

          {activeTab === 'documents' ? <section className="e2e-card">
            <h3>Documents</h3>
            <div className="vx-doc-list">
              {latestDocuments(docs).map((d) => (
                <div className={classNames('vx-doc-row', previewType === d.type && 'open')} key={d.type}>
                  <button type="button" className="vx-doc-row-head" disabled={!d.doc} onClick={() => setPreviewType(previewType === d.type ? null : d.type)}>
                    <strong>{d.label}</strong>
                    <span>{d.doc?.uploaded_at ? new Date(d.doc.uploaded_at).toLocaleDateString('en-IN') : 'Not uploaded'}</span>
                    <b className={classNames('doc-status', statusTone(d.doc?.status || 'pending'))}>{d.doc ? (d.doc.status === 'verified' ? (d.doc.reviewed_by ? `approved by ${d.doc.reviewed_by.split('@')[0]}` : 'approved, reviewer not recorded') : d.doc.status === 'rejected' ? 're-upload asked' : 'to review') : 'missing'}</b>
                  </button>
                  {previewType === d.type && d.doc ? <div className="vx-doc-row-body">
                    <div className="vx-preview small"><DocumentPreview vendorId={vendor.vendor_id} doc={d.doc} /></div>
                    <div className="inline-actions">
                      <a className="cx-button small ghost" href={documentFileUrl(vendor.vendor_id, d.doc.id)} target="_blank" rel="noreferrer">Open</a>
                      {canWrite && d.doc.status !== 'verified' ? <button disabled={busy} onClick={() => runAction(`${d.label} approved.`, () => apiRequest(`admin/vendors/${vendor.vendor_id}/documents/verify`, {
                        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ document_ids: [d.doc!.id], status: 'verified', notify: false }),
                      }).then(() => undefined))}>Approve</button> : null}
                      {canWrite && navigate ? <button onClick={() => navigate('approval', { vendorId: vendor.vendor_id })}>Review in Verification</button> : null}
                    </div>
                  </div> : null}
                </div>
              ))}
            </div>
          </section> : null}

          {activeTab === 'operations' && canWrite ? <section className="e2e-card">
            <h3>Credentials</h3>
            <div className="form-grid-compact two">
              <label>New PIN<input value={pin} maxLength={4} onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 4))} placeholder="auto if blank" /></label>
              <label>Password<input value={password} onChange={(e) => setPassword(e.target.value)} placeholder="auto if blank" /></label>
            </div>
            <div className="inline-actions">
              <button disabled={busy || (pin.length > 0 && pin.length < 4)} onClick={() => confirmAndRun('Reset this cafe PIN? The owner will need the new credentials.', 'PIN reset.', () => apiRequest<{ data?: { pin_code?: string } }>(`admin/vendors/${vendor.vendor_id}/credentials/reset-pin`, {
                method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ pin: pin || undefined }),
              }).then((d) => { setPin(''); return d.data?.pin_code ? `PIN reset. The new PIN is ${d.data.pin_code}. Give it to the owner.` : undefined; }))}>Reset PIN</button>
              <button disabled={busy} onClick={() => confirmAndRun('Reset this cafe password and notify the owner?', 'Password reset.', () => apiRequest(`admin/vendors/${vendor.vendor_id}/credentials/reset-password`, {
                method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: password || undefined, notify: true }),
              }).then(() => { setPassword(''); }))}>Reset Password</button>
            </div>
          </section> : null}

          {activeTab === 'operations' ? <CafeDataReset vendorId={vendor.vendor_id} canClear={can('cafes.delete')} onCleared={onChanged} /> : null}

          {activeTab === 'devices' ? <CafeDevices vendorId={vendor.vendor_id} canUnlink={canWrite} /> : null}

          {activeTab === 'team' ? <section className="e2e-card">
            <h3>Team Access</h3>
            {(detail?.team_access?.staff || []).map((staff) => (
              <div className="mini-row" key={staff.id}><span>{staff.name} · {staff.role}</span><div className="inline-actions"><b>{staff.is_active ? 'active' : 'inactive'}</b>{canWrite ? <><button disabled={busy} onClick={() => runAction(`Staff ${staff.is_active ? 'disabled' : 'enabled'}.`, () => apiRequest(`admin/vendors/${vendor.vendor_id}/team-access/staff/${staff.id}`, {
                method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ is_active: !staff.is_active }),
              }).then(() => undefined))}>{staff.is_active ? 'Disable' : 'Enable'}</button><button className="danger" disabled={busy} onClick={() => confirmAndRun(`Remove ${staff.name} from this cafe? They can no longer sign in to its dashboard.`, 'Staff removed.', () => apiRequest(`admin/vendors/${vendor.vendor_id}/team-access/staff/${staff.id}`, { method: 'DELETE' }).then(() => undefined))}>Remove</button></> : null}</div></div>
            ))}
            {detail?.team_access && !detail.team_access.staff.length ? <p>No staff yet. The owner uses their own login.</p> : null}
            {canWrite ? <><div className="form-grid-compact two">
              <label>Staff Name<input value={staffName} onChange={(e) => setStaffName(e.target.value)} /></label>
              <label>Role<input value="staff" readOnly /></label>
            </div>
            <div className="inline-actions"><button disabled={busy || !staffName.trim()} onClick={() => runAction('Staff added.', () => apiRequest(`admin/vendors/${vendor.vendor_id}/team-access/staff`, {
              method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: staffName.trim(), role: 'staff', is_active: true }),
            }).then(() => { setStaffName(''); }))}>Add Staff</button></div></> : null}
          </section> : null}

          {activeTab === 'plan' ? <NextCharge vendorId={vendor.vendor_id} cafeName={name} plans={plans} canChange={can('money.write')} refreshKey={detail} onChanged={() => { void load(); onChanged(); }} /> : null}

          {activeTab === 'plan' ? <WhatsAppCreditsCard vendorId={vendor.vendor_id} cafeName={name} canChange={can('money.write')} /> : null}

          {activeTab === 'plan' ? <section className="e2e-card">
            <h3>Subscription</h3>
            <p>{currentPlanName} · {currentPlanStatus}{currentPlanSource ? ` · ${currentPlanSource}` : ''}</p>
            {activeSubscription ? <div className="mini-row"><span>Dashboard access (with payment grace days)</span><b>{dateInputValue(activeSubscription.period_start) || '-'} to {dateInputValue(activeSubscription.period_end) || '-'}</b></div> : null}
            {can('money.write') ? <><div className="form-grid-compact four">
              <label>Plan<select value={manualPlan} onChange={(event) => setManualPlan(event.target.value)}>{planCodes.map((code) => <option key={code} value={code}>{planName(code)}{plans.some((plan) => plan.code === code && plan.legacy) ? ' (older plan)' : ''}</option>)}</select></label>
              <label>From<input type="date" value={manualStart} onChange={(event) => setManualStart(event.target.value)} /></label>
              <label>To<input type="date" value={manualEnd} min={manualStart || undefined} onChange={(event) => setManualEnd(event.target.value)} /></label>
              <label>Amount<input type="number" min="0" value={manualAmount} onChange={(event) => setManualAmount(event.target.value)} placeholder="0" /></label>
            </div>
            <div className="inline-actions">
              <button disabled={busy || !manualPlan || !manualStart || !manualEnd} onClick={applyManualPlan}>Apply Period</button>
              {soldCodes.map((code) => (
                <button key={code} disabled={busy} onClick={() => confirmAndRun(`Change this cafe to the ${planName(code)} plan?`, `Plan changed to ${planName(code)}.`, () => apiRequest(`admin/vendors/${vendor.vendor_id}/subscriptions/change`, {
                  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ package_code: code, immediate: true }),
                }).then(() => undefined))}>{planName(code)}</button>
              ))}
              <button disabled={busy} onClick={() => confirmAndRun('Provision the default subscription plan for this cafe?', 'Default plan provisioned.', () => apiRequest(`admin/vendors/${vendor.vendor_id}/subscriptions/provision-default`, { method: 'POST' }).then(() => undefined))}>Default Plan</button>
            </div></> : <p>Changing the plan needs a Finance, Admin or Owner account.</p>}
          </section> : null}

          {activeTab === 'bookings' ? <CafeBookings vendorId={vendor.vendor_id} canWrite={canWrite} /> : null}

          {activeTab === 'bookings' && bookingQueue.length ? <section className="e2e-card booking-queue-card">
            <h3>Kiosk queue</h3>
            {queueRows.map((entry) => <div className="mini-row" key={entry.id}><span>#{entry.booking_id || entry.id} · Console {entry.console_id}</span><select aria-label={`Status of queue entry ${entry.id}`} disabled={busy || !canWrite} value={entry.status} onChange={(event) => runAction('Queue entry updated.', () => apiRequest(`admin/vendors/${vendor.vendor_id}/booking-queue/${entry.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status: event.target.value }) }).then(() => undefined))}><option value="queued">Queued</option><option value="started">Started</option><option value="completed">Completed</option><option value="cancelled">Cancelled</option></select></div>)}
          </section> : null}

          {activeTab === 'notices' && canWrite ? <section className="e2e-card">
            <h3>Owner Notices</h3>
            <label>Message<textarea value={ownerMessage} onChange={(event) => setOwnerMessage(event.target.value)} placeholder="Add an optional note for the cafe owner" /></label>
            <label>Promotion plan<select value={promotionPlan} onChange={(event) => setPromotionPlan(event.target.value)}>{soldCodes.map((code) => <option key={code} value={code}>{planName(code)}</option>)}</select></label>
            <div className="inline-actions">
              <button disabled={busy} onClick={() => confirmAndRun(`Send the ${planName(promotionPlan)} promotion to this cafe?`, 'Promotion email sent.', () => apiRequest(`admin/vendors/${vendor.vendor_id}/notifications/promotion/early-onboard`, {
                method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ sent_by: 'super_admin_dashboard', message: ownerMessage || undefined, package_code: promotionPlan }),
              }).then(() => undefined))}>Send Promotion</button>
              <button disabled={busy} onClick={() => confirmAndRun('Send this deactivation notice to the cafe owner?', 'Deactivation notice sent.', () => apiRequest(`admin/vendors/${vendor.vendor_id}/notifications/deactivation`, {
                method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ reason: ownerMessage || 'Admin review', sent_by: 'super_admin_dashboard' }),
              }).then(() => undefined))}>Send Notice</button>
            </div>
          </section> : null}

          {activeTab === 'followups' ? <VendorFollowups vendorId={vendor.vendor_id} canWrite={canWrite} /> : null}
          {activeTab === 'activity' ? <VendorActivity vendorId={vendor.vendor_id} /> : null}
        </div>
    </Drawer>
  );
}
