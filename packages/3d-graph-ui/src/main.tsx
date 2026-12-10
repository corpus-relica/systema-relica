import React, { useState } from "react";
import ReactDOM from "react-dom/client";
import App from "./App.tsx";
import "./index.css";
import type { Fact, Uid } from "@relica/types";
import { EntityMetadata, ResolveEntities } from "./types";

// Explicit metadata for this demo; no descendant-cone initialization or Portal.
const demoMetadata: EntityMetadata[] = [
  { uid: "730000", nature: "anything", category: "anything" },
  { uid: "1", nature: "kind", category: "anything" },
  { uid: "2", nature: "kind", category: "anything" },
  { uid: "3", nature: "individual", category: "anything" },
];
const resolveEntities: ResolveEntities = async (uids) => {
  const requested = new Set(uids);
  return demoMetadata.filter((entity) => requested.has(entity.uid));
};

const graphFacts: Array<Fact> = [
  {
    fact_uid: "1",
    language_uid: "1",
    language: "English",
    collection_uid: "1",
    collection_name: "collection name",
    lh_context_uid: "1",
    lh_context_name: "context name",
    lh_object_uid: "1",
    lh_object_name: "object name",
    rel_type_uid: "1146",
    rel_type_name: "is a specialization of",
    rh_object_uid: "730000",
    rh_object_name: "anything",
    author: "marc christophe",
    effective_from: "09-25-2023",
    latest_update: "09-25-2023",
    approval_status: "proposed",
    reference: "https://www.google.com",
    sequence: 1,
    partial_definition: "you suck",
    full_definition: "you suck a whole lot",
  },
  {
    fact_uid: "2",
    language_uid: "1",
    language: "English",
    collection_uid: "1",
    collection_name: "collection name",
    lh_context_uid: "1",
    lh_context_name: "context name",
    lh_object_uid: "2",
    lh_object_name: "foobarbaz quux",
    rel_type_uid: "1146",
    rel_type_name: "is a specialization of",
    rh_object_uid: "1",
    rh_object_name: "object name",
    author: "marc christophe",
    effective_from: "09-25-2023",
    latest_update: "09-25-2023",
    approval_status: "proposed",
    reference: "https://www.google.com",
    sequence: 1,
    partial_definition: "you suck",
    full_definition: "you suck a whole lot",
  },
  {
    fact_uid: "3",
    language_uid: "1",
    language: "English",
    collection_uid: "1",
    collection_name: "collection name",
    lh_context_uid: "1",
    lh_context_name: "context name",
    lh_object_uid: "3",
    lh_object_name: "'killroy'",
    rel_type_uid: "1225",
    rel_type_name: "is classified as",
    rh_object_uid: "2",
    rh_object_name: "foobarbaz quuz",
    author: "marc christophe",
    effective_from: "02-06-2024",
    latest_update: "02-06-2024",
    approval_status: "proposed",
    reference: "https://www.google.com",
    sequence: 1,
    partial_definition: "you suck",
    full_definition: "you suck a whole lot",
  },
  {
    fact_uid: "4",
    language_uid: "1",
    language: "English",
    collection_uid: "1",
    collection_name: "collection name",
    lh_context_uid: "1",
    lh_context_name: "context name",
    lh_object_uid: "3",
    lh_object_name: "'the damage-uh''",
    rel_type_uid: "1981",
    rel_type_name: "is a synonym of",
    rh_object_uid: "3",
    rh_object_name: "'killroy'",
    author: "marc christophe",
    effective_from: "02-06-2024",
    latest_update: "02-06-2024",
    approval_status: "proposed",
    reference: "https://www.google.com",
    sequence: 1,
    partial_definition: "street name",
    full_definition: "is known on the street by name",
  },
  {
    fact_uid: "5",
    language_uid: "1",
    language: "English",
    collection_uid: "1",
    collection_name: "collection name",
    lh_context_uid: "1",
    lh_context_name: "context name",
    lh_object_uid: "3",
    lh_object_name: "'mr nice guy''",
    rel_type_uid: "1986",
    rel_type_name: "is an inverse of",
    rh_object_uid: "3",
    rh_object_name: "'killroy'",
    author: "marc christophe",
    effective_from: "02-07-2024",
    latest_update: "02-07-2024",
    approval_status: "proposed",
    reference: "https://www.google.com",
    sequence: 1,
    partial_definition: "nobody calls him this",
    full_definition: "don't ever call him this",
  },
];

// const nodeNames = new Set<Uid>();
// const relNames = new Set<Uid>();

// graphFacts.forEach(([from, rel, to]) => {
//   nodeNames.add(from);
//   nodeNames.add(to);
//   relNames.add(rel);
// });

// const nd: NodeData[] = Array.from(nodeNames).map((name) => ({
//   id: name,
//   name: "" + name,
//   val: 0.25,
// }));
// const ed: EdgeData[] = graphFacts.map(([from, rel, to]) => ({
//   source: from,
//   target: to,
//   label: rel,
//   id: Math.random(),
// }));

const rootElement = document.getElementById("root");
let root: ReactDOM.Root | null = null;

let paletteMap = new Map<Uid, string>();
paletteMap.set("1146", "#ff0000");

const Harness = ({ facts }: { facts: Array<Fact> }) => {
  const [selectedNode, setSelectedNode] = useState<Uid | null>("1");
  const [selectedEdge, setSelectedEdge] = useState<Uid | null>("1");

  return (
    <React.StrictMode>
      <App
        resolveEntities={resolveEntities}
        facts={facts}
        paletteMap={paletteMap}
        selectedNode={selectedNode}
        selectedEdge={selectedEdge}
        onNodeClick={(id) => {
          setSelectedNode(id);
        }}
        onNodeRightClick={() => {}}
        onStageClick={() => {
          setSelectedNode(null); // Clear selection on stage click
        }}
        onEdgeRollOver={() => {}}
        onEdgeRollOut={() => {}}
        onEdgeClick={(id) => {
          setSelectedEdge(id);
        }}
        onEdgeRightClick={() => {}}
      />
    </React.StrictMode>
  );
};

const init = (facts: Array<Fact>) => {
  if (rootElement) {
    if (!root) {
      root = ReactDOM.createRoot(rootElement);
    }
    root.render(<Harness facts={facts} />);
  }
};

// Initialize with empty array
init([]);

// Update with new facts after 3 seconds
setTimeout(() => {
  init(graphFacts); // Assuming graphFacts is available in this scope
}, 500);
