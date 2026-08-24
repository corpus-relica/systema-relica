import { makeAutoObservable, observable } from "mobx";
import {
  NodeData,
  EdgeData,
  Fact,
  NodeAffordance,
  HoveredAffordance,
} from "../types";
import SimulationStore from "./SimulationStore";

// Type definition
type Category = {
  [name: string]: {
    uid: number;
    descendants: Array<number>;
  };
};

// #907 Task 2: category resolution order. MOST-SPECIFIC-FIRST is load-bearing —
// the quintessential roots NEST (role ⊂ aspect, information 970002 ⊂ aspect
// (#901), occurrence ⊂ state ⊂ relation), so a nested category checked after
// its container is silently shadowed. Same rule as the backend _getCategoryImpl.
const CATEGORY_ORDER: Array<{ name: string; uid: number }> = [
  { name: "Physical Object", uid: 730044 },
  { name: "Occurrence", uid: 193671 },
  { name: "Role", uid: 160170 },
  { name: "Information", uid: 970002 },
  { name: "Aspect", uid: 790229 },
  { name: "Relation", uid: 2850 },
];

class RootStore {
  simulationStore: SimulationStore;

  nodeData: Map<number, NodeData>;
  edgeData: Map<number, EdgeData> = new Map();

  hoveredLink: number | null = null;
  hoveredNode: number | null = null;
  selectedNode: number | null = null;
  selectedEdge: number | null = null;

  // #1013: which label icon the pointer is over (set by the strip's DOM
  // pointer events). Read by App's mouse-up to route the click.
  hoveredAffordance: HoveredAffordance | null = null;

  // #1013: the mounted affordance strip's DOM element (at most one — it only
  // exists for the hovered label). The strip is DOM over the canvas, so the
  // raycast underneath sees empty space (or another label) and would
  // clear/replace hoveredNode — which unmounts the strip under the cursor.
  // The raycast asks this element `matches(":hover")` instead of trusting a
  // boolean we'd have to clear: pointerleave never fires when the strip is
  // torn down under the pointer (e.g. its entity just got unloaded), and a
  // remembered flag would wedge every rollover after that. Non-observable —
  // a DOM ref, not state.
  affordanceStripEl: HTMLElement | null = null;

  // #1013: icon config reaches NodeLabel through the store (it takes no props
  // from GraphRenderer), same route as categories/paletteMap.
  nodeAffordances: NodeAffordance[] = [];

  private sleepTimer: number = 0;
  private sleepDelay: number = 30000;
  isRunning: boolean = false;

  // #907 Task 4: convergence-based sleep. ngraph reports stability per step;
  // after a minimum run we sleep once it stays stable for a streak of ticks.
  // The 30s sleepDelay above remains as the hard cap for layouts that never
  // settle. Plain counters — excluded from MobX (mutated inside rAF).
  private ticksSinceWake: number = 0;
  private stableTicks: number = 0;
  private static readonly MIN_RUN_TICKS = 60;
  private static readonly STABLE_TICKS_TO_SLEEP = 30;

  // r3f invalidate() for frameloop="demand" — registered by GraphRenderer.
  // The sim's rAF loop is the one imperative render trigger the canvas can't
  // see on its own (React tree updates and OrbitControls auto-invalidate).
  private invalidateFrame: (() => void) | null = null;

  paletteMap: Map<number, string> = new Map();

  // Variable initialization with default value
  categories: Category = {};

  // #907 Task 2: derived, NON-observable lookup structures. getNodeColor runs
  // for every node on every GraphRenderer render, so category membership must
  // be O(1) (Set.has, not descendants.includes over cones of 10k+ uids) and
  // the final color memoized per uid. Excluded from MobX so the memo write
  // inside getNodeColor isn't a state mutation during render. Rebuilt/cleared
  // whenever setCategories changes the cones.
  private categoryCones: Map<string, Set<number>> = new Map();
  private colorMemo: Map<number, string> = new Map();

  // #908 Task 4: mounted NodeLabel billboard groups, keyed by uid — React
  // owns which labels exist, the imperative frame loop owns where they are.
  // Per-mount (NOT module-level) so two graph instances can't collide.
  labelGroups: Map<number, { position: { set(x: number, y: number, z: number): void } }> =
    new Map();

  // #908 Task 7: same contract for unary/self-loop cluster groups (one per
  // node with self-loops), keyed by the node uid.
  unaryGroups: Map<number, { position: { set(x: number, y: number, z: number): void } }> =
    new Map();

  constructor() {
    makeAutoObservable(this, {
      // derived caches / plain counters / callbacks, not state (see above)
      labelGroups: false,
      unaryGroups: false,
      affordanceStripEl: false,
      // @ts-ignore private fields are valid MobX annotation keys
      categoryCones: false,
      colorMemo: false,
      ticksSinceWake: false,
      stableTicks: false,
      invalidateFrame: false,
    });
    this.nodeData = observable.map<number, NodeData>();
    this.simulationStore = new SimulationStore();
  }

  private rebuildCategoryDerived = () => {
    this.categoryCones = new Map(
      Object.entries(this.categories).map(([name, cat]) => [
        name,
        new Set(cat.descendants),
      ])
    );
    this.colorMemo.clear();
    // (no explicit invalidate needed: label colors are consumed by observer
    // renders, which track `categories` and auto-invalidate under demand mode)
  };

  private isInCategory = (name: string, id: number): boolean => {
    const cat = this.categories[name];
    if (!cat) return false;
    if (cat.uid === id) return true;
    return this.categoryCones.get(name)?.has(id) ?? false;
  };

  addNode = (node: NodeData, nearUid?: number) => {
    if (!this.nodeData.has(node.id)) {
      this.nodeData.set(node.id, node);
      // #919: spawn hint — an expansion-loaded node materializes at the
      // already-placed node it connects to (position cache still wins inside
      // addEntity, so returning nodes keep their remembered spot).
      const spawnAt =
        nearUid !== undefined
          ? this.simulationStore.getPositionOf(nearUid)
          : null;
      this.simulationStore.addEntity(node, spawnAt ?? undefined);
      this.wake();
    }
  };

  removeNode = (id: number) => {
    this.nodeData.delete(id);
    this.simulationStore.removeEntity(id);
    this.wake();
  };

  addEdge = (fact: Fact) => {
    if (!this.edgeData.has(fact.fact_uid)) {
      const source = fact.lh_object_uid;
      const target = fact.rh_object_uid;
      const edge: EdgeData = {
        id: fact.fact_uid,
        type: fact.rel_type_uid,
        label: fact.rel_type_name,
        source,
        target,
        // data: fact,
      };
      this.edgeData.set(fact.fact_uid, edge);
      // no need to simulate unary relation (self-loop)
      if (source !== target) this.simulationStore.addLink(edge, fact);
      this.wake();
    }
  };

  removeEdge = (id: number) => {
    this.edgeData.delete(id);
    this.simulationStore.removeLink(id);
    this.wake();
  };

  // Update an existing node's display name (e.g. after an entity rename) so the
  // label re-renders without removing/re-adding the node and losing its layout.
  updateNodeName = (id: number, name: string) => {
    const node = this.nodeData.get(id);
    if (node && node.name !== name) {
      this.nodeData.set(id, Object.assign({}, node, { name }));
      this.wake();
    }
  };

  // Update an existing edge's label (e.g. after a relation kind is renamed).
  updateEdgeLabel = (id: number, label: string) => {
    const edge = this.edgeData.get(id);
    if (edge && edge.label !== label) {
      this.edgeData.set(id, Object.assign({}, edge, { label }));
      this.wake();
    }
  };

  // Atomically update an edge's label AND its source/target AND its relation
  // type — e.g. after a re-expression (#832) that swaps lh/rh (inverse phrase),
  // or a relation-type swap (#838) that changes rel_type_uid. The edge's `type`
  // drives its rendered colour (paletteMap.get(type) in GraphRenderer), so a
  // type change must update `type` here or the colour goes stale. ngraph has no
  // "update link" primitive, so a topology change must removeLink + addLink to
  // re-seat the physics link on the new endpoints.
  reExpressEdge = (
    id: number,
    label: string,
    source: number,
    target: number,
    type?: number
  ) => {
    const edge = this.edgeData.get(id);
    if (!edge) return;

    const labelChanged = edge.label !== label;
    const topologyChanged = edge.source !== source || edge.target !== target;
    const typeChanged = type !== undefined && edge.type !== type;
    if (!labelChanged && !topologyChanged && !typeChanged) return;

    const updatedEdge: EdgeData = Object.assign(
      {},
      edge,
      { label, source, target },
      type !== undefined ? { type } : {}
    );
    this.edgeData.set(id, updatedEdge);

    if (topologyChanged && source !== target) {
      // removeLink must precede addLink — addLink guards on links.has(id).
      // addLink only reads source/target from the edge and stores arg2 as the
      // link's data, so a minimal fact placeholder suffices here.
      this.simulationStore.removeLink(id);
      this.simulationStore.addLink(updatedEdge, { fact_uid: id } as any);
    }

    this.wake();
  };

  setInvalidate = (fn: (() => void) | null) => {
    this.invalidateFrame = fn;
  };

  wake = () => {
    this.isRunning = true;
    this.ticksSinceWake = 0;
    this.stableTicks = 0;
    if (this.sleepTimer) {
      clearInterval(this.sleepTimer);
      this.sleepTimer = 0;
    } else {
      this.tickAnim();
    }
    //@ts-ignore
    this.sleepTimer = setTimeout(() => {
      this.setIsRunning(false);
    }, this.sleepDelay);
  };

  tickAnim = () => {
    requestAnimationFrame(() => {
      if (this.isRunning) {
        const stable = this.simulationStore.stepLayout();
        // demand-mode: each physics tick must request a canvas frame
        this.invalidateFrame?.();
        this.ticksSinceWake++;
        if (stable && this.ticksSinceWake > RootStore.MIN_RUN_TICKS) {
          this.stableTicks++;
          if (this.stableTicks >= RootStore.STABLE_TICKS_TO_SLEEP) {
            // converged — sleep early instead of running out the 30s cap
            this.setIsRunning(false);
          }
        } else {
          this.stableTicks = 0;
        }
        this.tickAnim();
      } else {
        clearInterval(this.sleepTimer);
        this.sleepTimer = 0;
      }
    });
  };

  setSelectedNode = (id: number | null) => {
    this.selectedNode = id;
  };

  setHoveredNode = (id: number | null) => {
    this.hoveredNode = id;
  };

  unsetHoveredNode = () => {
    this.hoveredNode = null;
  };

  setSelectedEdge = (id: number | null) => {
    this.selectedEdge = id;
  };

  setHoveredLink = (id: number | null) => {
    this.hoveredLink = id;
  };

  unsetHoveredLink = () => {
    this.hoveredLink = null;
  };

  setHoveredAffordance = (uid: number, id: string) => {
    const cur = this.hoveredAffordance;
    if (cur && cur.uid === uid && cur.id === id) return;
    this.hoveredAffordance = { uid, id };
  };

  unsetHoveredAffordance = () => {
    if (this.hoveredAffordance !== null) this.hoveredAffordance = null;
  };

  setAffordanceStripElement = (el: HTMLElement | null) => {
    this.affordanceStripEl = el;
    // strip gone ⇒ nothing can be hovered on it
    if (el === null) this.unsetHoveredAffordance();
  };

  /** True while the pointer is physically over the mounted affordance strip. */
  isPointerOnAffordanceStrip = (): boolean =>
    this.affordanceStripEl !== null && this.affordanceStripEl.matches(":hover");

  setNodeAffordances = (affordances: NodeAffordance[] | null | undefined) => {
    this.nodeAffordances = affordances ?? [];
  };

  setIsRunning = (isRunning: boolean) => {
    this.isRunning = isRunning;
  };

  setPaletteMap = (paletteMap: Map<number, string> | null) => {
    if (!paletteMap) {
      paletteMap = new Map();
    } else {
      this.paletteMap = paletteMap;
    }
  };

  setCategories = (
    newCats: Array<{
      uid: number;
      name: string;
      descendants: Array<number>;
    }> | null
  ) => {
    if (!newCats) {
      this.categories = {};
      this.rebuildCategoryDerived();
    } else {
      if (Object.keys(this.categories).length > 0) {
        // we have to be very deliberate about updates here
        // for each category we have to check if the conents of cat.descendants
        // is different from the contents of this.categories[cat.name].descendants
        // if it is, we have to update the descendants
        // if it isn't, we can ignore it

        // Only rebuild the derived Sets/memo when something actually changed —
        // setCategories fires on every App render, and an unconditional rebuild
        // would clear the color memo each time.
        let changed = false;
        newCats.forEach((cat) => {
          if (this.categories[cat.name]) {
            const currDesc = this.categories[cat.name].descendants;
            const newDesc = cat.descendants;
            //set equality check
            // TODO: for now we are just going to check lengths, this should be sufficient for the additive case...if there is a deletion/insertion than we will need to be more meticulous
            if (currDesc.length !== newDesc.length) {
              this.categories[cat.name].descendants = cat.descendants;
              changed = true;
            }
          } else {
            this.categories[cat.name] = {
              uid: cat.uid,
              descendants: cat.descendants,
            };
            changed = true;
          }
        });
        if (changed) this.rebuildCategoryDerived();
      } else {
        // TODO: somewher in the stack of this application must reduce unnecessary calls to this function
        newCats.forEach((cat) => {
          this.categories[cat.name] = {
            uid: cat.uid,
            descendants: cat.descendants,
          };
        });
        this.rebuildCategoryDerived();
      }
    }
  };

  // ["#8d70c9",
  // "#7fa44a",
  // "#ca5686",
  // "#49adad",
  // "#c7703f"]
  catColors: {
    [key: number]: string;
  } = {
    730044: "#8d70c9",
    193671: "#7fa44a",
    160170: "#ca5686",
    790229: "#49adad",
    // #901: viewfinder ENTITY_COLORS.information — keep in sync with tokens.ts
    970002: "#4a86c5",
    2850: "#c7703f",
  };

  getNodeCategory = (id: number) => {
    if (id === 730000) return "Root";

    for (const { name } of CATEGORY_ORDER) {
      if (this.isInCategory(name, id)) return name;
    }
    return "Unknown";
  };

  getNodeColor = (id: number) => {
    const memoized = this.colorMemo.get(id);
    if (memoized !== undefined) return memoized;

    const cat = this.getNodeCategory(id);
    let color: string;
    if (cat === "Root") {
      color = "#fff";
    } else {
      const entry = CATEGORY_ORDER.find((c) => c.name === cat);
      color = (entry && this.catColors[entry.uid]) || "#999";
    }

    this.colorMemo.set(id, color);
    return color;
  };
}

export default RootStore;
