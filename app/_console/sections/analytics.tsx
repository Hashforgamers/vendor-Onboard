'use client';

import PlatformAnalyticsPage from '../../analytics';
import { apiRequest } from '../lib';

export default function AnalyticsSection() {
  return <PlatformAnalyticsPage api={apiRequest} />;
}
