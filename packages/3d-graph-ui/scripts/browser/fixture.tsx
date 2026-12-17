import React, { useState } from "react";
import { createRoot } from "react-dom/client";
import { observable, runInAction } from "mobx";
import App from "./src/App";
import {
  ANYTHING,
  ASPECT,
  INFORMATION,
  OCCURRENCE,
  PHYSICAL_OBJECT,
  RELATION,
  ROLE,
  STATE,
  SPECIALIZATION,
  type Uid,
} from "@relica/types";
import { snapshot, wake, pause } from "./probe";
declare const __BEFORE__: boolean;
const count = Math.min(
  1000,
  Math.max(24, Number(new URLSearchParams(location.search).get("nodes")) || 24),
);
const categories = [
  "physical-object",
  "aspect",
  "information",
  "role",
  "relation",
  "state",
  "occurrence",
  "anything",
];
const roots = [
  PHYSICAL_OBJECT,
  ASPECT,
  INFORMATION,
  ROLE,
  RELATION,
  STATE,
  OCCURRENCE,
  ANYTHING,
];
// Some other relation for the chain links.
const NEXT: Uid = "4907";
const metadata = new Map(),
  facts: any[] = [];
// The fixture counts its things 1, 2, 3 … and names each by its count as
// text: a UID is text (#33).
for (let n = 1; n <= count; n++) {
  const uid = String(n);
  metadata.set(uid, {
    uid,
    nature: n % 3 === 0 ? "individual" : "kind",
    category: categories[(n - 1) % 8],
  });
  const add = (id: number, target: number, type: Uid) =>
    facts.push({
      fact_uid: String(id),
      lh_object_uid: uid,
      rh_object_uid: String(target),
      rel_type_uid: type,
      lh_object_name: "Entity " + uid,
      rh_object_name: "Entity " + target,
      rel_type_name: type,
    });
  if (n + 8 <= count) add(n, n + 8, SPECIALIZATION);
  if (n < count) add(count + n, n + 1, NEXT);
}
const palette = observable.map<Uid, string>([
  [SPECIALIZATION, "#bbaadd"],
  [NEXT, "#55aaaa"],
]);
const cones = categories.map((name, i) => ({
  uid: roots[i],
  name,
  descendants: [...metadata]
    .filter(([, m]) => m.category === name)
    .map(([uid]) => uid),
}));
function Fixture() {
  const [lensEnabled, setLensEnabled] = useState(
    new URLSearchParams(location.search).get("lens") !== "off",
  );
  const [lensMode, setLensMode] = useState<"depth" | "center">("depth");
  const [name, setName] = useState("spherical"),
    [selected, setSelected] = useState<Uid | null>(null),
    [shown, setShown] = useState(true),
    [data, setData] = useState(facts),
    [report, setReport] = useState("Ready"),
    [calls, setCalls] = useState(0),
    [busy, setBusy] = useState(false);
  const resolve = React.useCallback(async (uids: Uid[]) => {
    setCalls((n) => n + 1);
    return uids.map((uid) => metadata.get(uid));
  }, []);
  const measure = (idle: boolean) => {
    if (!idle) wake();
    const start = performance.now();
    setBusy(true);
    setReport(
      idle
        ? "Measuring idle for 3 seconds"
        : "Measuring actual rendering for 10 seconds",
    );
    setTimeout(
      () => {
        setReport(JSON.stringify(snapshot(start), null, 2));
        setBusy(false);
      },
      idle ? 3000 : 10000,
    );
  };
  return (
    <>
      <header>
        <b>
          {__BEFORE__ ? "Before epic" : "After epic"} · {count} nodes ·{" "}
          {data.length} facts · metadata calls {calls} · selected{" "}
          {selected ?? "none"}
        </b>
        <button onClick={() => setName("spherical")}>Sphere</button>
        {!__BEFORE__ && (
          <button onClick={() => setName("quintessential")}>Planes</button>
        )}
        {!__BEFORE__ && (
          <>
            <button
              aria-pressed={lensEnabled}
              onClick={() => setLensEnabled(!lensEnabled)}
            >
              Lens enabled
            </button>
            <button
              aria-pressed={lensMode === "depth"}
              onClick={() => setLensMode("depth")}
            >
              Depth lens
            </button>
            <button
              aria-pressed={lensMode === "center"}
              onClick={() => setLensMode("center")}
            >
              Center lens
            </button>
            <button onClick={pause}>Pause layout</button>
          </>
        )}
        <button onClick={() => setSelected(1)}>Focus entity 1</button>
        <button onClick={() => setShown(!shown)}>
          {shown ? "Unmount" : "Mount"}
        </button>
        <button disabled={busy} onClick={() => measure(false)}>
          Measure active
        </button>
        <button disabled={busy} onClick={() => measure(true)}>
          Measure idle
        </button>
        <button onClick={() => runInAction(() => palette.set(4907, "#ff8800"))}>
          Recolor
        </button>
      </header>
      <div id="graph">
        {shown && (
          <App
            cameraLens={name === "spherical" && lensEnabled ? lensMode : false}
            categories={cones}
            facts={data}
            resolveEntities={resolve}
            layout={{ name }}
            selectedNode={selected}
            selectedEdge={null}
            paletteMap={palette}
            onNodeClick={setSelected}
            onStageClick={() => setSelected(null)}
            onNodeRightClick={(uid) => setSelected(uid)}
            nodeAffordances={[{ id: "unload", glyph: "×", title: "Unload" }]}
            onNodeAffordance={(uid) =>
              setData((current) =>
                current.filter(
                  (f) => f.lh_object_uid !== uid && f.rh_object_uid !== uid,
                ),
              )
            }
          />
        )}
      </div>
      <pre aria-label="Measurement result">{report}</pre>
    </>
  );
}
createRoot(document.getElementById("root")!).render(<Fixture />);
