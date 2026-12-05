'use client';

import { useState } from 'react';
import { X } from 'lucide-react';
import { apiRequest, todayIso, to12h } from '../lib';

// Super admin "Onboard Cafe": only what creating the cafe needs. Documents, registration,
// GST, bank details and day-wise hours are added later by the owner from the dashboard
// ("Complete your profile" checklist) or by the team from Verification.
const DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
const CONSOLES = [
  { slug: 'pc', label: 'PCs' },
  { slug: 'playstation', label: 'PlayStations' },
  { slug: 'xbox', label: 'Xbox' },
  { slug: 'vr_headset', label: 'VR' },
] as const;
type ConsoleSlug = (typeof CONSOLES)[number]['slug'];

export default function OnboardCafeModal({ onClose, onCreated }: { onClose: () => void; onCreated: () => void }) {
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [moreOpen, setMoreOpen] = useState(false);
  const [form, setForm] = useState({
    cafe_name: '',
    owner_name: '',
    email: '',
    phone: '',
    city: '',
    state: '',
    country: 'India',
    pin: '',
    password: '',
    open24: false,
    open: '10:00',
    close: '23:00',
    slot: '30',
  });
  const [consoles, setConsoles] = useState<Record<ConsoleSlug, { count: string; rate: string }>>({
    pc: { count: '10', rate: '80' },
    playstation: { count: '', rate: '' },
    xbox: { count: '', rate: '' },
    vr_headset: { count: '', rate: '' },
  });

  const setField = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) => {
    setForm((prev) => ({ ...prev, [key]: value }));
  };
  const setConsole = (slug: ConsoleSlug, key: 'count' | 'rate', value: string) => {
    setConsoles((prev) => ({ ...prev, [slug]: { ...prev[slug], [key]: value.replace(/\D/g, '').slice(0, key === 'count' ? 3 : 6) } }));
  };

  const submit = async () => {
    setSaving(true);
    setError('');
    setMessage('');
    try {
      const email = form.email.trim().toLowerCase();
      if (!form.cafe_name.trim() || !form.owner_name.trim() || !email) {
        throw new Error('Cafe name, owner name and email are required.');
      }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('Enter a valid owner email.');
      const phone = form.phone.replace(/\D/g, '');
      if (phone && phone.length !== 10) throw new Error('Phone must be 10 digits.');
      if (!form.city.trim()) throw new Error('City is required.');
      const games = CONSOLES
        .map(({ slug }) => ({ name: slug, total_slot: Number(consoles[slug].count || 0), rate_per_slot: Number(consoles[slug].rate || 0) }))
        .filter((game) => game.total_slot > 0);
      if (games.length === 0) throw new Error('Add at least one console.');
      if (games.some((game) => game.rate_per_slot <= 0)) throw new Error('Add a price per slot for every console type you added.');
      if (!form.open24 && form.open === form.close) throw new Error('Open and close time cannot be the same. Use "Open 24 hours" instead.');

      const open = form.open24 ? '12:00 AM' : to12h(form.open);
      const close = form.open24 ? '12:00 AM' : to12h(form.close);
      const payload = {
        cafe_name: form.cafe_name.trim(),
        owner_name: form.owner_name.trim(),
        vendor_account_email: email,
        vendor_pin: form.pin || undefined,
        vendor_password: form.password || undefined,
        contact_info: { email, phone, website: undefined },
        physicalAddress: {
          street: form.city.trim() || 'Main Street',
          city: form.city.trim(),
          state: form.state.trim(),
          zipCode: '000000',
          country: form.country.trim() || 'India',
        },
        business_registration_details: {
          registration_number: `HASH-${Date.now()}`,
          business_type: 'private_limited',
          tax_id: '',
          registration_date: todayIso(),
        },
        document_submitted: {
          business_registration: false,
          owner_identification_proof: false,
          tax_identification_number: false,
          bank_acc_details: false,
        },
        timing: Object.fromEntries(DAYS.map((day) => [day, {
          open,
          close,
          closed: false,
          is_24_hours: form.open24,
          slot_duration: Number(form.slot),
        }])),
        opening_day: todayIso(),
        slot_duration: Number(form.slot),
        amenities: { seating_area: true, washroom: true, air_conditioner: true },
        available_games: games,
      };
      const body = new FormData();
      body.append('json', JSON.stringify(payload));
      await apiRequest<{ message?: string; vendor_id?: number }>('onboard', { method: 'POST', body });
      setMessage('Cafe created. The owner gets their login by email and can add documents, GST and bank details from the dashboard.');
      onCreated();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to onboard cafe.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-panel compact-modal" onClick={(event) => event.stopPropagation()}>
        <div className="modal-head">
          <div>
            <h2>Onboard Cafe</h2>
            <p>Only the basics. The owner adds documents, GST and bank details later from their dashboard.</p>
          </div>
          <button className="icon-button" onClick={onClose} aria-label="Close"><X size={18} /></button>
        </div>
        {error ? <div className="action-notice bad">{error}</div> : null}
        {message ? <div className="action-notice good">{message}</div> : null}

        <div className="form-grid-compact two">
          <label>Cafe name<input value={form.cafe_name} onChange={(e) => setField('cafe_name', e.target.value)} autoFocus /></label>
          <label>Owner name<input value={form.owner_name} onChange={(e) => setField('owner_name', e.target.value)} /></label>
          <label>Owner email<input type="email" value={form.email} onChange={(e) => setField('email', e.target.value)} /></label>
          <label>Phone<input value={form.phone} inputMode="numeric" onChange={(e) => setField('phone', e.target.value.replace(/\D/g, '').slice(0, 10))} /></label>
          <label>City<input value={form.city} onChange={(e) => setField('city', e.target.value)} /></label>
          <label>State<input value={form.state} onChange={(e) => setField('state', e.target.value)} /></label>
        </div>

        <p className="onboard-subhead">Consoles <span>count and price per slot</span></p>
        <div className="form-grid-compact four">
          {CONSOLES.map(({ slug, label }) => (
            <label key={slug}>
              {label}
              <span className="onboard-console">
                <input value={consoles[slug].count} inputMode="numeric" placeholder="0" aria-label={`${label} count`} onChange={(e) => setConsole(slug, 'count', e.target.value)} />
                <input value={consoles[slug].rate} inputMode="numeric" placeholder="₹" aria-label={`${label} price per slot`} onChange={(e) => setConsole(slug, 'rate', e.target.value)} />
              </span>
            </label>
          ))}
        </div>

        <p className="onboard-subhead">Hours <span>same every day</span></p>
        <div className="form-grid-compact four">
          <label className="onboard-check"><input type="checkbox" checked={form.open24} onChange={(e) => setField('open24', e.target.checked)} />Open 24 hours</label>
          <label>Opens<input type="time" value={form.open} disabled={form.open24} onChange={(e) => setField('open', e.target.value)} /></label>
          <label>Closes<input type="time" value={form.close} disabled={form.open24} onChange={(e) => setField('close', e.target.value)} /></label>
          <label>Slot
            <select value={form.slot} onChange={(e) => setField('slot', e.target.value)}>
              <option value="30">30 min</option>
              <option value="60">60 min</option>
            </select>
          </label>
        </div>

        <button type="button" className="cx-link onboard-more" onClick={() => setMoreOpen((open) => !open)} aria-expanded={moreOpen}>
          {moreOpen ? 'Hide' : 'More options'}: PIN, temporary password, country
        </button>
        {moreOpen ? (
          <div className="form-grid-compact">
            <label>Owner PIN<input value={form.pin} maxLength={4} placeholder="Auto" onChange={(e) => setField('pin', e.target.value.replace(/\D/g, '').slice(0, 4))} /></label>
            <label>Temp password<input value={form.password} placeholder="Auto" onChange={(e) => setField('password', e.target.value)} /></label>
            <label>Country<input value={form.country} onChange={(e) => setField('country', e.target.value)} /></label>
          </div>
        ) : null}

        <div className="modal-actions">
          <button className="action-button secondary small-action" onClick={onClose}>Cancel</button>
          <button className="action-button primary small-action" onClick={submit} disabled={saving}>{saving ? 'Creating...' : 'Create Cafe'}</button>
        </div>
      </div>
    </div>
  );
}
