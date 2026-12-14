import type { AutomationAction, AutomationCondition, AutomationTrigger } from '@workproof/shared';

export interface AutomationRule {
  id: string;
  name: string;
  trigger: AutomationTrigger;
  conditions: AutomationCondition[];
  actions: AutomationAction[];
  enabled: boolean;
  runCount: number;
  lastRunAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AutomationRun {
  id: string;
  trigger: string;
  entityType: string;
  entityId: string;
  status: 'SUCCEEDED' | 'FAILED' | 'SKIPPED';
  attempts: number;
  results: {
    index?: number;
    type?: string;
    ok?: boolean;
    detail?: string;
    field?: string;
    passed?: boolean;
  }[];
  error: string | null;
  nextAttemptAt: string | null;
  createdAt: string;
}

export interface DryRun {
  record: { type: string; id: string; label: string } | null;
  matched: boolean;
  conditions: (AutomationCondition & { actual: unknown; passed: boolean })[];
  actions: { type: string; description: string; recipients: number | null }[];
}

export interface Option {
  id: string;
  name: string;
}
