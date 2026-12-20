'use client';

import { useCallback, useEffect, useState } from 'react';
import { DatabaseBackup, Download, Eraser } from 'lucide-react';
import { apiRequest } from '../lib';
import { errorText, formatDate } from '../ui';
import {
  DataResetPreview, DataResetRecord, DataResetResult,
  backupFileName, confirmMatches, dataResetBody, hasDataToClear, rupees,
} from './cafe-data-reset-lib';

/** Operations tab: clear a cafe's bookings and transactions, for a cafe that practised
 * on the dashboard before going live. Review counts, type the cafe name, delete. */
export default function CafeDataReset({ vendorId, canClear, onCleared }: {
  vendorId: number;
  canClear: boolean;
  onCleared?: () => void;
}) {
  const [includeWallets, setIncludeWallets] = useState(true);
  const [preview, setPreview] = useState<DataResetPreview | null>(null);
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState<'' | 'preview' | 'delete' | 'backup'>('');
  const [error, setError] = useState('');
  const [result, setResult] = useState<DataResetResult | null>(null);
  const [history, setHistory] = useState<DataResetRecord[]>([]);

  const loadHistory = useCallback(async () => {
    try {
      const data = await apiRequest<{ resets: DataResetRecord[] }>(`admin/vendors/${vendorId}/data-resets`);
      setHistory(data.resets || []);
    } catch {
      setHistory([]);
    }
  }, [vendorId]);

  useEffect(() => { void loadHistory(); }, [loadHistory]);

  const review = async (wallets = includeWallets) => {
    setBusy('preview');
    setError('');
    setResult(null);
    setTyped('');
    try {
      const data = await apiRequest<{ preview: DataResetPreview }>(`admin/vendors/${vendorId}/data-reset?include_wallets=${wallets ? 1 : 0}`);
      setPreview(data.preview);
    } catch (e) {
      setPreview(null);
      setError(errorText(e, 'Could not count this cafe\'s data.'));
    } finally {
      setBusy('');
    }
  };

  const clear = async () => {
    if (!preview || !confirmMatches(preview, typed)) return;
    setBusy('delete');
    setError('');
    try {
      const data = await apiRequest<{ result: DataResetResult }>(`admin/vendors/${vendorId}/data-reset`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(dataResetBody(preview, typed)),
      });
      setResult(data.result);
      setPreview(null);
      setTyped('');
      await loadHistory();
      onCleared?.();
    } catch (e) {
      setError(errorText(e, 'Nothing was deleted.'));
    } finally {
      setBusy('');
    }
  };

  const downloadBackup = async (resetId: number, cafe: string, createdAt?: string) => {
    setBusy('backup');
    setError('');
    try {
      const data = await apiRequest<{ backup: unknown }>(`admin/vendors/${vendorId}/data-resets/${resetId}/backup`);
      const url = URL.createObjectURL(new Blob([JSON.stringify(data.backup, null, 2)], { type: 'application/json' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = backupFileName(cafe, resetId, createdAt);
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e) {
      setError(errorText(e, 'Could not download the backup.'));
    } finally {
      setBusy('');
    }
  };

  const toggleWallets = (value: boolean) => {
    setIncludeWallets(value);
    if (preview) void review(value);
  };

  const ready = preview && hasDataToClear(preview);
  const matches = confirmMatches(preview, typed);

  return (
    <section className="e2e-card data-reset-card">
      <h3><Eraser size={16} /> Clear bookings and transactions</h3>
      <p>For a cafe that practised on the dashboard before going live. Deletes all of this cafe&apos;s bookings, transactions and session history up to now. Consoles, games, prices, opening hours, staff, gamers and passes stay. Hash payouts and invoices are never touched.</p>

      {error ? <div className="action-notice bad">{error}</div> : null}

      {result ? <div className="action-notice good">
        Cleared {result.bookings.toLocaleString('en-IN')} bookings and {result.transactions.toLocaleString('en-IN')} transactions ({rupees(result.amount)}).
        {result.consoles_freed ? ` ${result.consoles_freed} PC(s) marked free.` : ''} A copy of all {result.rows_backed_up.toLocaleString('en-IN')} rows was saved first.
        <div className="inline-actions">
          <button disabled={busy !== ''} onClick={() => void downloadBackup(result.reset_id, history[0]?.cafe_name || `cafe-${vendorId}`, history[0]?.created_at)}><Download size={14} /> Download backup</button>
        </div>
      </div> : null}

      <div className="data-reset-option">
        <label><input type="checkbox" checked={includeWallets} disabled={busy !== ''} onChange={(e) => toggleWallets(e.target.checked)} /> <span>Also clear gamer wallet, credit and time-wallet history (balances go to ₹0, accounts stay)</span></label>
      </div>

      {!preview ? <div className="inline-actions">
        <button disabled={busy !== ''} onClick={() => void review()}>{busy === 'preview' ? 'Counting…' : 'Review what will be deleted'}</button>
      </div> : null}

      {preview && !ready ? <div className="action-notice">This cafe has no bookings or transactions to clear.</div> : null}

      {preview && ready ? <div className="data-reset-review">
        <div className="mini-row"><span>Bookings</span><b>{preview.bookings.toLocaleString('en-IN')}</b></div>
        <div className="mini-row"><span>Transactions</span><b>{preview.transactions.toLocaleString('en-IN')} · {rupees(preview.amount)}</b></div>
        {preview.first_date ? <div className="mini-row"><span>Dates</span><b>{formatDate(preview.first_date)} to {formatDate(preview.last_date)}</b></div> : null}
        {Object.entries(preview.groups).map(([group, rows]) => (
          <div className="mini-row" key={group}><span>{preview.group_labels[group] || group}</span><b>{rows.toLocaleString('en-IN')} rows</b></div>
        ))}
        <details>
          <summary>Every table ({preview.tables.length})</summary>
          {preview.tables.map((t) => <div className="mini-row" key={t.table}><span><code>{t.table}</code></span><b>{t.rows.toLocaleString('en-IN')}</b></div>)}
          {preview.unlinked.map((u) => <div className="mini-row" key={`${u.table}.${u.column}`}><span><code>{u.table}.{u.column}</code> kept, link cleared</span><b>{u.rows.toLocaleString('en-IN')}</b></div>)}
          {preview.balance_resets.map((b) => <div className="mini-row" key={b.table}><span><code>{b.table}</code> balance set to 0</span><b>{b.rows.toLocaleString('en-IN')}</b></div>)}
        </details>
        {preview.warnings.map((w) => <div className="action-notice" key={w}>{w}</div>)}

        {canClear ? <>
          <label className="data-reset-confirm"><span>Type <b>{preview.cafe.confirm_name}</b> to confirm</span>
            <input value={typed} onChange={(e) => setTyped(e.target.value)} placeholder={preview.cafe.confirm_name} autoComplete="off" spellCheck={false} />
          </label>
          <div className="inline-actions">
            <button className="danger" disabled={!matches || busy !== ''} onClick={() => void clear()}>
              {busy === 'delete' ? 'Deleting…' : `Delete ${preview.bookings.toLocaleString('en-IN')} bookings and ${preview.transactions.toLocaleString('en-IN')} transactions`}
            </button>
            <button disabled={busy !== ''} onClick={() => { setPreview(null); setTyped(''); }}>Cancel</button>
          </div>
          <p className="muted-value">This can&apos;t be undone from the console. A JSON copy of every deleted row is kept and can be downloaded below.</p>
        </> : <div className="action-notice">Only an Owner or Admin can clear a cafe&apos;s data.</div>}
      </div> : null}

      {history.length ? <div className="data-reset-history">
        <h4><DatabaseBackup size={14} /> Earlier clears</h4>
        {history.map((h) => (
          <div className="mini-row" key={h.id}>
            <span>{formatDate(h.created_at, true)} · {h.actor_email || 'unknown'} · {(h.bookings ?? 0).toLocaleString('en-IN')} bookings, {(h.transactions ?? 0).toLocaleString('en-IN')} transactions</span>
            {canClear ? <button disabled={busy !== ''} onClick={() => void downloadBackup(h.id, h.cafe_name, h.created_at)}><Download size={14} /> Backup</button> : <b>{h.rows_backed_up.toLocaleString('en-IN')} rows saved</b>}
          </div>
        ))}
      </div> : null}
    </section>
  );
}
