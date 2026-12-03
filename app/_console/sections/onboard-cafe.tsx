'use client';

import { useState } from 'react';
import { X } from 'lucide-react';
import { apiRequest, todayIso, to12h } from '../lib';

export default function OnboardCafeModal({ onClose, onCreated }: { onClose: () => void; onCreated: () => void }) {
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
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
    machines: '10',
    rate: '120',
    open: '09:00',
    close: '23:00',
  });

  const setField = (key: keyof typeof form, value: string) => {
    setForm((prev) => ({ ...prev, [key]: value }));
  };

  const submit = async () => {
    setSaving(true);
    setError('');
    setMessage('');
    try {
      if (!form.cafe_name.trim() || !form.owner_name.trim() || !form.email.trim()) {
        throw new Error('Cafe name, owner name, and email are required.');
      }
      const phone = form.phone.replace(/\D/g, '');
      if (phone && phone.length !== 10) {
        throw new Error('Phone must be 10 digits.');
      }
      const payload = {
        cafe_name: form.cafe_name.trim(),
        owner_name: form.owner_name.trim(),
        vendor_account_email: form.email.trim().toLowerCase(),
        vendor_pin: form.pin || undefined,
        vendor_password: form.password || undefined,
        contact_info: { email: form.email.trim().toLowerCase(), phone, website: undefined },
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
        timing: Object.fromEntries(['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].map((day) => [day, {
          open: to12h(form.open),
          close: to12h(form.close),
          closed: false,
        }])),
        opening_day: todayIso(),
        slot_duration: 30,
        amenities: { seating_area: true, washroom: true, air_conditioner: true },
        available_games: [{ name: 'pc', total_slot: Number(form.machines || 1), rate_per_slot: Number(form.rate || 0) }],
      };
      const body = new FormData();
      body.append('json', JSON.stringify(payload));
      await apiRequest<{ message?: string; vendor_id?: number }>('onboard', { method: 'POST', body });
      setMessage('Cafe onboarded successfully.');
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
          <div><h2>Onboard Cafe</h2><p>Create a vendor record with starter inventory and hours.</p></div>
          <button className="icon-button" onClick={onClose}><X size={18} /></button>
        </div>
        {error ? <div className="action-notice bad">{error}</div> : null}
        {message ? <div className="action-notice good">{message}</div> : null}
        <div className="form-grid-compact">
          <label>Cafe Name<input value={form.cafe_name} onChange={(e) => setField('cafe_name', e.target.value)} /></label>
          <label>Owner Name<input value={form.owner_name} onChange={(e) => setField('owner_name', e.target.value)} /></label>
          <label>Email<input value={form.email} onChange={(e) => setField('email', e.target.value)} /></label>
          <label>Phone<input value={form.phone} onChange={(e) => setField('phone', e.target.value.replace(/\D/g, '').slice(0, 10))} /></label>
          <label>City<input value={form.city} onChange={(e) => setField('city', e.target.value)} /></label>
          <label>State<input value={form.state} onChange={(e) => setField('state', e.target.value)} /></label>
          <label>Country<input value={form.country} onChange={(e) => setField('country', e.target.value)} /></label>
          <label>Owner PIN<input value={form.pin} maxLength={4} onChange={(e) => setField('pin', e.target.value.replace(/\D/g, '').slice(0, 4))} /></label>
          <label>Temp Password<input value={form.password} onChange={(e) => setField('password', e.target.value)} /></label>
          <label>Machines<input value={form.machines} onChange={(e) => setField('machines', e.target.value.replace(/\D/g, ''))} /></label>
          <label>Rate / Slot<input value={form.rate} onChange={(e) => setField('rate', e.target.value.replace(/\D/g, ''))} /></label>
          <label>Hours<input value={`${form.open} - ${form.close}`} readOnly /></label>
        </div>
        <div className="modal-actions">
          <button className="action-button secondary small-action" onClick={onClose}>Cancel</button>
          <button className="action-button primary small-action" onClick={submit} disabled={saving}>{saving ? 'Saving...' : 'Create Cafe'}</button>
        </div>
      </div>
    </div>
  );
}
