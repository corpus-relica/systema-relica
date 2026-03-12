import { Workflow, WorkflowRegistry, Node } from "@corpus-relica/reflex";
import { stepSpecsById } from "./step-specs";

// ---------------------------------------------------------------------------
// Helper — build a step node with a GellishStepSpec as opaque NodeSpec
// ---------------------------------------------------------------------------

function stepNode(stepId: string): Node {
  const spec = stepSpecsById[stepId];
  if (!spec) {
    throw new Error(`Unknown step spec: ${stepId}`);
  }
  return { id: stepId, spec: spec as any };
}

function terminalNode(id: string): Node {
  return {
    id,
    spec: {
      id,
      description: "Workflow complete",
      create: [],
      fieldSources: [],
      terminal: true,
    } as any,
  };
}

// ---------------------------------------------------------------------------
// new-physical-object: 6 step nodes + DONE terminal = 7 nodes, 6 edges
// ---------------------------------------------------------------------------

const stepIds = [
  "define-supertype-physical-object",
  "define-synonyms-codes-and-abbreviations",
  "specify-distinguishing-qualitative-aspects",
  "define-qualitative-aspect",
  "specify-intended-function",
  "specify-defining-components-of-physical-object",
];

const physObjNodes: Record<string, Node> = {};
for (const id of stepIds) {
  physObjNodes[id] = stepNode(id);
}
physObjNodes["DONE"] = terminalNode("DONE");

const physObjEdges = stepIds.map((id, i) => ({
  id: `e-${i}`,
  from: id,
  to: i < stepIds.length - 1 ? stepIds[i + 1] : "DONE",
  event: "NEXT",
}));

export const newPhysicalObjectWorkflow: Workflow = {
  id: "new-physical-object",
  entry: stepIds[0],
  nodes: physObjNodes,
  edges: physObjEdges,
};

// ---------------------------------------------------------------------------

export const specifyDefiningIntrinsicAspectWorkflow: Workflow = {
  id: "specify-defining-intrinsic-aspect",
  entry: "specify-defining-intrinsic-aspect",
  nodes: {
    "specify-defining-intrinsic-aspect": stepNode(
      "specify-defining-intrinsic-aspect",
    ),
    DONE: terminalNode("DONE"),
  },
  edges: [
    {
      id: "e-0",
      from: "specify-defining-intrinsic-aspect",
      to: "DONE",
      event: "NEXT",
    },
  ],
};

// ---------------------------------------------------------------------------
// new-qualitative-aspect: 1 step node + DONE = 2 nodes, 1 edge
// ---------------------------------------------------------------------------

export const newQualitativeAspectWorkflow: Workflow = {
  id: "new-qualitative-aspect",
  entry: "define-qualitative-aspect",
  nodes: {
    "define-qualitative-aspect": stepNode("define-qualitative-aspect"),
    DONE: terminalNode("DONE"),
  },
  edges: [
    {
      id: "e-0",
      from: "define-qualitative-aspect",
      to: "DONE",
      event: "NEXT",
    },
  ],
};

// ---------------------------------------------------------------------------
// new-conceptual-aspect: 1 step node + DONE = 2 nodes, 1 edge
// ---------------------------------------------------------------------------

export const newConceptualAspectWorkflow: Workflow = {
  id: "new-conceptual-aspect",
  entry: "define-conceptual-aspect",
  nodes: {
    "define-conceptual-aspect": stepNode("define-conceptual-aspect"),
    DONE: terminalNode("DONE"),
  },
  edges: [
    {
      id: "e-0",
      from: "define-conceptual-aspect",
      to: "DONE",
      event: "NEXT",
    },
  ],
};

// ---------------------------------------------------------------------------
// Registry helper
// ---------------------------------------------------------------------------

export function registerGellishWorkflows(registry: WorkflowRegistry): void {
  // Register sub-workflows first (they may be referenced by invocations later)
  registry.register(newQualitativeAspectWorkflow);
  registry.register(newConceptualAspectWorkflow);
  registry.register(newPhysicalObjectWorkflow);
  //
  registry.register(specifyDefiningIntrinsicAspectWorkflow);
}

// Workflow metadata for listing in Viewfinder
export const workflowMetadata: Record<
  string,
  { id: string; name: string; description: string; stepCount: number }
> = {
  "new-physical-object": {
    id: "new-physical-object",
    name: "New Physical Object",
    description:
      "Define a new physical object type with classification, aspects, and components",
    stepCount: 6,
  },
  "specify-defining-intrinsic-aspect": {
    id: "specify-defining-intrinsic-aspect",
    name: "Specify Defining Intrinsic Aspect",
    description:
      "Specify the defining intrinsic aspect of the new concept physical object",
    stepCount: 1,
  },
  "new-qualitative-aspect": {
    id: "new-qualitative-aspect",
    name: "New Qualitative Aspect",
    description: "Define a qualitative subtype of a conceptual aspect",
    stepCount: 1,
  },
  "new-conceptual-aspect": {
    id: "new-conceptual-aspect",
    name: "New Conceptual Aspect",
    description: "Define a conceptual aspect",
    stepCount: 1,
  },
};
