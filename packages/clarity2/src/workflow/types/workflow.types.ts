import { Fact } from '@relica/types';

// ---------------------------------------------------------------------------
// Field source types (ported from old clarity-core stepDefs.ts)
// ---------------------------------------------------------------------------

export type SourceType =
  | 'context'
  | 'knowledge-graph'
  | 'workflow'
  | 'context | workflow'
  | 'knowledge-graph | workflow';

export interface FieldSource {
  field: string;
  thatField?: string;
  source: SourceType;
  workflowId?: string;
  query?: string;
}

// ---------------------------------------------------------------------------
// Gellish step spec — opaque to Reflex, interpreted by agent
// ---------------------------------------------------------------------------

export interface GellishStepSpec {
  id: string;
  description: string;
  match: string[];
  create: string[];
  fieldSources: FieldSource[];
  terminal?: boolean;
}

// ---------------------------------------------------------------------------
// Workflow status
// ---------------------------------------------------------------------------

export enum WorkflowStatus {
  NOT_STARTED = 'not-started',
  IN_PROGRESS = 'in-progress',
  PENDING = 'pending',
  COMPLETED = 'completed',
}

// ---------------------------------------------------------------------------
// Viewfinder-facing state shape
// ---------------------------------------------------------------------------

export interface ViewfinderWorkflowState {
  workflow: {
    id: string;
    currentStep: {
      id: string;
      description: string;
      match: string[];
      fieldSources: FieldSource[];
    } | null;
    status: string;
    isFinalStep: boolean;
  };
  stack: string[];
  context: Record<string, { uid: number; value: string }>;
  isComplete: boolean;
  tree: Array<[string, string | null]>;
  facts: Fact[];
}

// ---------------------------------------------------------------------------
// Internal session type
// ---------------------------------------------------------------------------

export interface WorkflowSession {
  sessionId: string;
  workflowId: string;
  status: WorkflowStatus;
  inputHistory: Map<string, Map<string, { uid: number; value: string }>>;
  context: Record<string, { uid: number; value: string }>;
  currentStepIndex: number;
}
