import type { JobStatus } from '@workproof/shared';

/** Mirrors of the API's job shapes (apps/api jobs.mapper.ts, evidence.service.ts, ...). */

export interface Assignee {
  userId: string;
  name: string | null;
  status: 'ASSIGNED' | 'ACCEPTED';
  assignedAt: string;
}

export interface JobSummary {
  id: string;
  number: string;
  title: string;
  status: JobStatus;
  priority: 'LOW' | 'NORMAL' | 'HIGH' | 'URGENT';
  customer: { id: string; name: string };
  site: { id: string; label: string; address: string } | null;
  jobType: {
    id: string;
    name: string;
    /** Whether evidence on this job records where it was taken (spec §8). */
    locationCapture?: 'OFF' | 'OPTIONAL' | 'REQUIRED';
  } | null;
  branchId: string | null;
  scheduledStart: string | null;
  scheduledEnd: string | null;
  estimatedMinutes: number | null;
  assignees: Assignee[];
  overdue: boolean;
}

export interface JobTask {
  id: string;
  title: string;
  status: 'OPEN' | 'DONE';
  required: boolean;
  completedBy: { id: string; name: string | null } | null;
  completedAt: string | null;
}

export interface OpenRequirement {
  field?: string;
  issue:
    'task_open' | 'checklist_item_open' | 'checklist_photo_missing' | 'evidence_missing' | string;
  meta?: {
    title?: string;
    label?: string;
    type?: string;
    needed?: number;
    have?: number;
    visibility?: string;
  };
}

export interface Job extends JobSummary {
  /** Answers to the company's own job fields (spec §9). */
  customFields: Record<string, string | number | boolean>;
  /** Sent back with edits so a stale copy cannot overwrite newer changes. */
  version: number;
  project: { id: string; number: string; name: string } | null;
  description: string | null;
  instructions: string | null;
  materials: string | null;
  site:
    | (JobSummary['site'] & {
        latitude: string | null;
        longitude: string | null;
        accessNotes: string | null;
      })
    | null;
  branch: { id: string; name: string } | null;
  billable: boolean;
  approvalPolicy: 'NONE' | 'SUPERVISOR' | 'CUSTOMER' | 'BOTH';
  requiredEvidence: { type: string; minimumCount: number; visibility: string }[];
  statusReason: string | null;
  createdBy: { id: string; name: string | null } | null;
  createdAt: string;
  startedAt: string | null;
  submittedAt: string | null;
  completedAt: string | null;
  tasks: JobTask[];
  checklist: {
    templateId: string;
    name: string;
    version: number;
    total: number;
    answered: number;
    requiredOpen: number;
  } | null;
  evidenceCount: number;
  openRequirements: OpenRequirement[];
  allowedTransitions: JobStatus[];
  isAssignee: boolean;
}

export interface JobComment {
  id: string;
  kind: 'COMMENT' | 'ISSUE';
  body: string;
  author: { id: string; name: string | null } | null;
  createdAt: string;
}

export interface ChecklistItemView {
  id: string;
  section: string | null;
  label: string;
  responseType: 'CHECKBOX' | 'YES_NO' | 'TEXT' | 'NUMBER' | 'DATE' | 'SELECT';
  required: boolean;
  evidenceRequired: boolean;
  options: string[] | null;
  evidenceCount: number;
  answer: {
    response: boolean | number | string | null;
    note: string | null;
    completedBy: { id: string; name: string | null } | null;
    completedAt: string;
  } | null;
}

export interface JobChecklist {
  template: { id: string; name: string; version: number } | null;
  items: ChecklistItemView[];
}

export interface Evidence {
  /** A small preview made by the server; the original stays at `url`. */
  thumbnailUrl: string | null;
  /** NOT_SCANNED when no virus scanner is set up. */
  scanStatus: 'NOT_SCANNED' | 'CLEAN' | 'INFECTED' | 'FAILED';
  id: string;
  fileName: string;
  mediaType: string;
  sizeBytes: number;
  evidenceType: string;
  visibility: 'INTERNAL' | 'CUSTOMER_VISIBLE';
  caption: string | null;
  checklistItemId: string | null;
  uploadedBy: { id: string; name: string | null };
  receivedAt: string | null;
  sha256Hash: string | null;
  deviceReported: {
    capturedAt: string | null;
    source: 'CAMERA' | 'GALLERY' | 'UNKNOWN';
    /** Where the device said it was; may be wrong or faked (spec §8). Removed after retention. */
    location?: { latitude: number; longitude: number; accuracyM: number | null } | null;
  };
  deletionRequest: {
    at: string;
    by: { id: string; name: string | null } | null;
    reason: string | null;
  } | null;
  url: string | null;
}

export interface StaffLane {
  userId: string;
  name: string;
  jobTitle: string | null;
  /** What the person can do (spec §6.2), to match people to jobs. */
  skills?: string[];
  role: { key: string; name: string };
  branch: { id: string; name: string } | null;
  jobs: number;
  scheduledMinutes: number;
}

export interface ScheduleWarnings {
  overlaps: {
    userId: string;
    jobId: string;
    jobNumber: string;
    title: string;
    scheduledStart: string;
    scheduledEnd: string;
  }[];
  outsideHours: boolean;
  /** People with time off on those days. Older responses may leave it out. */
  onLeave?: { userId: string; startsOn: string; endsOn: string; reason: string | null }[];
}

export interface JobType {
  id: string;
  name: string;
  description: string | null;
  defaultDurationMinutes: number | null;
  defaultPriority: JobSummary['priority'];
  billableDefault: boolean;
  approvalPolicy: Job['approvalPolicy'];
  checklist: { familyId: string; name: string | null } | null;
  requiredEvidence: Job['requiredEvidence'];
  /** Whether evidence records where it was taken (spec §8): off unless the company turns it on. */
  locationCapture?: 'OFF' | 'OPTIONAL' | 'REQUIRED';
  status: 'ACTIVE' | 'INACTIVE';
}

export interface ChecklistTemplate {
  id: string;
  familyId: string;
  name: string;
  jobTypeId: string | null;
  version: number;
  active: boolean;
  items: {
    id: string;
    section: string | null;
    label: string;
    responseType: ChecklistItemView['responseType'];
    required: boolean;
    evidenceRequired: boolean;
    options: string[] | null;
  }[];
}

export interface AppNotification {
  id: string;
  eventType: string;
  payload: {
    jobId?: string;
    jobNumber?: number;
    title?: string;
    reason?: string | null;
    actorName?: string | null;
    /** Where a notification that is not about a job leads (an app path). */
    link?: string | null;
  };
  createdAt: string;
  read: boolean;
}
