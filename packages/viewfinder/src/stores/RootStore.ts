import GraphViewStore from "./GraphViewStore";
import { makeObservable, observable, computed, action } from "mobx";
import type { Fact } from "@relica/types";
import FactDataStore from "./FactDataStore";
// import EntityDataStore from "./EntityDataStore";
import ColorPaletteStore from "./ColorPaletteStore";
// import SemanticModelStore from "./SemanticModelStore";
import SetupStore from "./SetupStore";
import AuthStore from "./AuthStore";
import NOUSDataStore from "./NOUSDataStore";
import PrismStore from "./PrismStore";

export class RootStore {
  factDataStore: FactDataStore;
  graphViewStore: GraphViewStore;
  // entityDataStore: EntityDataStore;
  colorPaletteStore: ColorPaletteStore;
  // semanticModelStore: SemanticModelStore;
  setupStore: SetupStore;
  authStore: AuthStore;
  nousDataStore: NOUSDataStore;
  prismStore: PrismStore;

  private _environmentId: string | null;

  constructor() {
    console.log("RootStore constructor");
    this.factDataStore = new FactDataStore();
    // this.graphViewStore = new GraphViewStore();
    // this.entityDataStore = new EntityDataStore(this.factDataStore);
    // this.semanticModelStore = new SemanticModelStore(this.factDataStore);
    this.colorPaletteStore = new ColorPaletteStore(this.factDataStore);
    this.setupStore = new SetupStore();
    this.authStore = new AuthStore();
    this.graphViewStore = new GraphViewStore(this.authStore);
    this.nousDataStore = new NOUSDataStore();
    this.prismStore = new PrismStore();

    this._environmentId = null;
    makeObservable<this, "_environmentId">(this, {
      _environmentId: observable,
      environmentId: computed,
      setEnvironmentFacts: action,
      clearSessionState: action,
    });
  }

  get environmentId(): string | null {
    return this._environmentId;
  }

  set environmentId(id: string | null) {
    console.log("Setting environmentId:", id);
    this._environmentId = id;
  }

  /** Publish the dataset identity and its fact snapshot in one observable transaction. */
  setEnvironmentFacts(id: string, facts: Fact[]) {
    this._environmentId = id;
    this.factDataStore.facts = facts;
  }

  clearSessionState() {
    this.graphViewStore.clear();
    this.factDataStore.clearFacts();
    this._environmentId = null;
    this.nousDataStore.clearMessages();
  }
}

const rootStore = new RootStore();
export default rootStore;
