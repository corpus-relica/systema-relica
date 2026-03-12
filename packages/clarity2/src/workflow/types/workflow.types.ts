import { Fact } from '@relica/types';

// ---------------------------------------------------------------------------
// Field source types — discriminated union per source type
// ---------------------------------------------------------------------------

export interface ContextSource {
  type: 'context';
}

export interface KnowledgeGraphSource {
  type: 'knowledge-graph';
  match: string[];
  matchVar: number;
}

export interface WorkflowSource {
  type: 'workflow';
  thatField: string;
  workflowId: string;
}

export type FieldSourceDef = ContextSource | KnowledgeGraphSource | WorkflowSource;

export interface FieldSource {
  field: string;
  sources: FieldSourceDef[];
}

// ---------------------------------------------------------------------------
// Gellish step spec — opaque to Reflex, interpreted by agent
// ---------------------------------------------------------------------------

export interface GellishStepSpec {
  id: string;
  description: string;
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
// Workflow stack frame — saved parent state during sub-workflow execution
// ---------------------------------------------------------------------------

export interface WorkflowStackFrame {
  workflowId: string;
  engine: any; // ReflexEngine (avoid circular import)
  agent: any;  // GellishWorkflowAgent (avoid circular import)
  context: Record<string, { uid: number; value: string }>;
  inputHistory: Map<string, Map<string, { uid: number; value: string }>>;
  status: WorkflowStatus;
  returnFieldId: string;    // parent field to receive sub-workflow result
  returnThatField: string;  // key in sub-workflow context to read result from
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
