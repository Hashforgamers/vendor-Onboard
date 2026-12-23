'use client';

import { useCallback, useEffect, useState } from 'react';
import { MonitorSmartphone, RefreshCcw, Unlink } from 'lucide-react';
import { apiRequest } from '../lib';
import { Pill, errorText, relativeTime } from '../ui';
import { CafeDevice, UnlinkResult, count, resultText, unlinkBody, unlinkable, validSelection } from './cafe-devices-lib';

/** Devices tab: the kiosk PCs and PS TVs linked to a cafe. Unlink the ticked ones, or all,
 * so the cafe can link them again. */
export default function CafeDevices({ vendorId, canUnlink }: { vendorId: number; canUnlink: boolean }) {
  const [devices, setDevices] = useState<CafeDevice[] | null>(null);
  const [selected, setSelected] = useState<number[]>([]);
  // What the confirm box is asking about: a list of stations, or 'all'.
  const [asking, setAsking] = useState<number[] | 'all' | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<UnlinkResult | null>(null);

  const load = useCallback(async () => {
    setBusy(true);
    setError('');
    try {
      const data = await apiRequest<{ devices: CafeDevice[] }>(`admin/vendors/${vendorId}/devices`);
      setDevices(data.devices);
    } catch (e) {
      setError(errorText(e, 'Could not load this cafe\'s devices.'));
    } finally {
      setBusy(false);
    }
  }, [vendorId]);

  useEffect(() => { void load(); }, [load]);

  const list = devices || [];
  const free = unlinkable(list);
  const chosen = validSelection(list, selected);
  const allTicked = free.length > 0 && chosen.length === free.length;

  const unlink = async () => {
    if (!asking) return;
    setBusy(true);
    setError('');
    setResult(null);
    try {
      const data = await apiRequest<UnlinkResult>(`admin/vendors/${vendorId}/devices/unlink`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(unlinkBody(asking === 'all' ? null : asking)),
      });
      setResult(data);
      setDevices(data.devices);
      setSelected([]);
    } catch (e) {
      setError(errorText(e, 'Could not unlink. Refresh the list and try again.'));
    } finally {
      setAsking(null);
      setBusy(false);
    }
  };

  const toggle = (id: number) => setSelected(chosen.includes(id) ? chosen.filter((x) => x !== id) : [...chosen, id]);
  const askingNames = asking === 'all' ? free.map((d) => d.name) : list.filter((d) => asking?.includes(d.console_id)).map((d) => d.name);

  return (
    <section className="e2e-card cafe-devices">
      <h3><MonitorSmartphone size={16} /> Linked devices{devices ? ` (${list.length})` : ''}</h3>
      <p>Kiosk PCs and PS TVs linked to this cafe. Unlink one to let the cafe set it up again. Stations, bookings and prices stay as they are.</p>

      {error ? <div className="action-notice bad" role="alert">{error}</div> : null}
      {result ? <div className={`action-notice ${result.skipped.length ? '' : 'good'}`} role="status">{resultText(result)}</div> : null}

      {!devices && busy ? <div className="action-notice">Loading devices…</div> : null}
      {devices && !list.length ? <div className="action-notice">No device is linked to this cafe.</div> : null}

      {list.length ? <div className="cafe-devices-list">
        {canUnlink ? <label className="cafe-device head">
          <input type="checkbox" checked={allTicked} disabled={busy || !free.length || asking !== null}
            onChange={() => setSelected(allTicked ? [] : free.map((d) => d.console_id))} />
          <span>Select all</span>
        </label> : null}
        {list.map((d) => (
          <label className="cafe-device" key={d.console_id}>
            {canUnlink ? <input type="checkbox" checked={chosen.includes(d.console_id)} disabled={busy || d.session_running || asking !== null} onChange={() => toggle(d.console_id)} /> : null}
            <span className="cafe-device-name">
              <strong>{d.name}</strong>
              <small>{d.device_type === 'CONSOLE_TV' ? `${d.station_type} · Hash PS TV` : 'PC kiosk'}{d.kiosk_id ? ` · ${d.kiosk_id}` : ''}</small>
            </span>
            {d.session_running ? <Pill tone="warn">Session running</Pill> : null}
            <Pill tone={d.online ? 'good' : 'neutral'}>{d.online ? 'Online' : d.last_seen_at ? `Seen ${relativeTime(d.last_seen_at)}` : 'Offline'}</Pill>
          </label>
        ))}
      </div> : null}

      {asking ? <div className="cafe-devices-confirm" role="alertdialog" aria-label="Confirm unlink">
        <p><b>Unlink {asking === 'all' ? `all ${count(free.length)}` : count(askingNames.length)}?</b> {askingNames.join(', ')}</p>
        <p>They stop working with Hash until the cafe owner signs in on each one and links it again.</p>
        <div className="inline-actions">
          <button className="danger" disabled={busy} onClick={() => void unlink()}>{busy ? 'Unlinking…' : 'Yes, unlink'}</button>
          <button disabled={busy} onClick={() => setAsking(null)}>Cancel</button>
        </div>
      </div> : <div className="inline-actions">
        {canUnlink && list.length ? <>
          <button disabled={busy || !chosen.length} onClick={() => setAsking(chosen)}><Unlink size={14} /> Unlink selected{chosen.length ? ` (${chosen.length})` : ''}</button>
          <button className="danger" disabled={busy || !free.length} onClick={() => setAsking('all')}><Unlink size={14} /> Unlink all</button>
        </> : null}
        <button disabled={busy} onClick={() => void load()}><RefreshCcw size={14} /> Refresh</button>
      </div>}
      {list.some((d) => d.session_running) ? <p className="muted-value">A device with a running session can&apos;t be unlinked. Ask the cafe to end the session first.</p> : null}
    </section>
  );
}
