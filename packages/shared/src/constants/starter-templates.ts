import type { BUSINESS_CATEGORIES } from '../schemas/auth';
import type { ChecklistResponseType } from '../schemas/checklist';
import type { RequiredEvidenceRule } from '../schemas/job';

/**
 * Industry starter templates (spec §4 Release 1.1 "industry templates"). A
 * company adds one in a click and gets a job type with its checklist and
 * evidence rules, which it can then change like any of its own. Nothing here is
 * shared between companies after it is added.
 */
export interface StarterTemplate {
  key: string;
  category: (typeof BUSINESS_CATEGORIES)[number];
  name: string;
  description: string;
  defaultDurationMinutes: number;
  requiredEvidence: RequiredEvidenceRule[];
  checklist: {
    section?: string;
    label: string;
    responseType?: ChecklistResponseType;
    options?: string[];
    evidenceRequired?: boolean;
    required?: boolean;
  }[];
}

const photos = (n: number, visibility: 'internal' | 'customer' = 'customer') => ({
  type: 'photo' as const,
  minimumCount: n,
  visibility,
});

export const STARTER_TEMPLATES: readonly StarterTemplate[] = [
  {
    key: 'office_cleaning',
    category: 'cleaning',
    name: 'Office cleaning',
    description: 'Regular cleaning of offices and shared areas.',
    defaultDurationMinutes: 120,
    requiredEvidence: [photos(2)],
    checklist: [
      { section: 'Floors', label: 'Vacuum carpets and mop hard floors' },
      { section: 'Floors', label: 'Clean under desks and behind doors' },
      { section: 'Washrooms', label: 'Clean toilets, sinks and mirrors', evidenceRequired: true },
      { section: 'Washrooms', label: 'Refill soap, paper and hand towels' },
      { section: 'Kitchen', label: 'Wipe counters, sink and appliances' },
      { section: 'Bins', label: 'Empty all bins and replace liners' },
      {
        section: 'Close',
        label: 'Anything to report to the client?',
        responseType: 'TEXT',
        required: false,
      },
    ],
  },
  {
    key: 'deep_cleaning',
    category: 'cleaning',
    name: 'Deep cleaning',
    description: 'One-off deep clean with before and after photos.',
    defaultDurationMinutes: 360,
    requiredEvidence: [photos(6)],
    checklist: [
      { section: 'Before', label: 'Before photos of every room taken', evidenceRequired: true },
      { label: 'Dust high surfaces, vents and light fittings' },
      { label: 'Degrease kitchen surfaces and appliances' },
      { label: 'Descale bathrooms and grout' },
      { label: 'Clean inside windows and frames' },
      { section: 'After', label: 'After photos of every room taken', evidenceRequired: true },
      { label: 'Rooms cleaned', responseType: 'NUMBER' },
    ],
  },
  {
    key: 'ac_service',
    category: 'maintenance',
    name: 'Air conditioner service',
    description: 'Routine service of split or ducted air conditioning units.',
    defaultDurationMinutes: 90,
    requiredEvidence: [photos(2)],
    checklist: [
      { label: 'Unit switched off and isolated before work' },
      { label: 'Filters cleaned or replaced', evidenceRequired: true },
      { label: 'Coils and drain line cleaned' },
      { label: 'Gas pressure', responseType: 'NUMBER', required: false },
      { label: 'Cooling tested after service', responseType: 'YES_NO' },
      {
        label: 'Condition of the unit',
        responseType: 'SELECT',
        options: ['Good', 'Needs attention soon', 'Needs repair now'],
      },
    ],
  },
  {
    key: 'repair_callout',
    category: 'maintenance',
    name: 'Repair call-out',
    description: 'A reported fault: find it, fix it and show the result.',
    defaultDurationMinutes: 60,
    requiredEvidence: [photos(2)],
    checklist: [
      { label: 'Fault found and described', responseType: 'TEXT' },
      { label: 'Photo of the fault', evidenceRequired: true },
      { label: 'Fixed on this visit', responseType: 'YES_NO' },
      { label: 'Parts used', responseType: 'TEXT', required: false },
      { label: 'Photo after the repair', evidenceRequired: true },
    ],
  },
  {
    key: 'site_inspection',
    category: 'construction',
    name: 'Site inspection',
    description: 'Progress and safety check on a building site.',
    defaultDurationMinutes: 90,
    requiredEvidence: [photos(4, 'internal')],
    checklist: [
      { section: 'Safety', label: 'Site entrance secured and signed' },
      { section: 'Safety', label: 'Workers wearing protective gear' },
      { section: 'Safety', label: 'Scaffolding and edges protected', evidenceRequired: true },
      {
        section: 'Progress',
        label: 'Work matches the plan for this stage',
        responseType: 'YES_NO',
      },
      { section: 'Progress', label: 'Percentage complete', responseType: 'NUMBER' },
      { section: 'Progress', label: 'Progress photos taken', evidenceRequired: true },
      { section: 'Issues', label: 'Issues found', responseType: 'TEXT', required: false },
    ],
  },
  {
    key: 'snag_fix',
    category: 'construction',
    name: 'Snag fixing',
    description: 'Fixing a listed defect before handover.',
    defaultDurationMinutes: 120,
    requiredEvidence: [photos(2)],
    checklist: [
      { label: 'Snag reference', responseType: 'TEXT' },
      { label: 'Photo before the fix', evidenceRequired: true },
      { label: 'Fixed and cleaned up' },
      { label: 'Photo after the fix', evidenceRequired: true },
    ],
  },
  {
    key: 'facility_check',
    category: 'facilities',
    name: 'Building walk-round',
    description: 'Routine check of a building’s common areas and systems.',
    defaultDurationMinutes: 60,
    requiredEvidence: [photos(1, 'internal')],
    checklist: [
      { label: 'Lights in common areas working', responseType: 'YES_NO' },
      { label: 'Fire exits clear', responseType: 'YES_NO' },
      { label: 'Fire extinguishers in date', responseType: 'YES_NO' },
      { label: 'Lift working', responseType: 'YES_NO', required: false },
      { label: 'Problems found', responseType: 'TEXT', required: false },
    ],
  },
  {
    key: 'garden_maintenance',
    category: 'landscaping',
    name: 'Garden maintenance',
    description: 'Lawn, hedges and beds on a regular visit.',
    defaultDurationMinutes: 180,
    requiredEvidence: [photos(2)],
    checklist: [
      { label: 'Lawns mowed and edged' },
      { label: 'Hedges trimmed' },
      { label: 'Beds weeded' },
      { label: 'Green waste removed' },
      { label: 'Photos of the finished garden', evidenceRequired: true },
    ],
  },
  {
    key: 'pest_treatment',
    category: 'pest_control',
    name: 'Pest treatment',
    description: 'Inspection and treatment, with what was used and where.',
    defaultDurationMinutes: 60,
    requiredEvidence: [photos(1, 'internal')],
    checklist: [
      {
        label: 'Pest found',
        responseType: 'SELECT',
        options: ['Rodents', 'Cockroaches', 'Termites', 'Mosquitoes', 'Other', 'None found'],
      },
      { label: 'Areas treated', responseType: 'TEXT' },
      { label: 'Product and amount used', responseType: 'TEXT' },
      { label: 'Customer told about safety and re-entry time' },
      { label: 'Bait stations checked', responseType: 'NUMBER', required: false },
      { label: 'Next visit due', responseType: 'DATE', required: false },
    ],
  },
];

export function starterTemplate(key: string) {
  return STARTER_TEMPLATES.find((t) => t.key === key);
}
