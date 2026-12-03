'use client';

import { useState } from 'react';
import PayoutsPage from '../../payouts';
import { apiRequest } from '../lib';
import { SearchField } from '../ui';

export default function PayoutsSection() {
  const [query, setQuery] = useState('');
  return (
    <div className="cx-stack">
      <div className="cx-toolbar end"><SearchField value={query} onChange={setQuery} placeholder="Filter cafes by name or ID" /></div>
      <PayoutsPage api={apiRequest} query={query} />
    </div>
  );
}
