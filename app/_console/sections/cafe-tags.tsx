import { Activity as Pulse } from 'lucide-react';
import { CafeUsage, TEAM_PLAN_HINT, teamPlanText, usageText } from './leads-shared';

/** Small tags on a card for a cafe that is on Hash: is it using Hash, and may it have paid offline. */
export function CafeTags({ stage, usage }: { stage: 'onboarded' | 'paid'; usage?: CafeUsage | null }) {
  const use = usageText(usage);
  const plan = stage === 'onboarded' ? teamPlanText(usage) : '';
  if (!use && !plan) return null;
  return (
    <div className="wx-card-tags">
      {use ? <span className={use.tone}><Pulse size={11} /> {use.text}</span> : null}
      {plan ? <span title={TEAM_PLAN_HINT}>{plan}</span> : null}
    </div>
  );
}
