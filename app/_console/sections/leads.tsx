'use client';

import OnboardingLeadsPage from '../../onboarding-leads';
import { apiRequest } from '../lib';

export default function LeadsSection() {
  return <OnboardingLeadsPage api={apiRequest} />;
}
