import { makeAutoObservable } from "mobx";
import type { Fact } from "@relica/types";
import { Concept } from "../types";

class FactDataStore {
  facts: Array<Fact> = [];
  concepts: Map<number, Concept> = new Map();

  constructor() {
    console.log("FactDataStore constructor");
    makeAutoObservable(this);
  }

  //

  addFact = (newFact: Fact) => {
    // check if fact already exists first

    if (this.facts.some((fact) => fact.fact_uid === newFact.fact_uid)) {
      console.log("fact already exists");
      return;
    }
    this.facts.push(newFact);
  };

  addFacts = (newFacts: Array<Fact>) => {
    // existing facts sub newFacts
    const tempFacts = this.facts.filter((fact) => {
      return !newFacts.some((newFact) => {
        return fact.fact_uid === newFact.fact_uid;
      });
    });
    this.facts = [...tempFacts, ...newFacts];
  };

  // todo: probably move this
  findDefinitiveFacts = (termUID: number) => {
    return this.facts.filter(
      (fact) =>
        fact.lh_object_uid === termUID &&
        [1146, 1225, 1726].includes(fact.rel_type_uid),
    );
  };

  findAllRelatedFacts = (termUID: number) => {
    return this.facts.filter(
      (fact) =>
        fact.lh_object_uid === termUID || fact.rh_object_uid === termUID,
    );
  };

  findAllRelatedFactsFOAF = (termUID: number) => {
    const relatedFacts = this.facts.filter(
      (fact) =>
        fact.lh_object_uid === termUID || fact.rh_object_uid === termUID,
    );
    const relatedFactsFOAF = relatedFacts.reduce<Fact[]>((acc, fact) => {
      const { lh_object_uid, rel_type_uid, rh_object_uid } = fact;
      const isLH = lh_object_uid === termUID;
      if (isLH) {
        return [...acc, ...this.findAllRelatedFacts(rh_object_uid)];
      } else {
        return [...acc, ...this.findAllRelatedFacts(lh_object_uid)];
      }
    }, []);
    // combine relatedFacts and relatedFactsFOAF
    const combinedFacts = [...relatedFacts, ...relatedFactsFOAF];
    const tempFactUIDs = new Set<number>();
    const uniqueFacts = combinedFacts.filter((fact) => {
      if (tempFactUIDs.has(fact.fact_uid)) {
        return false;
      } else {
        tempFactUIDs.add(fact.fact_uid);
        return true;
      }
    });
    return uniqueFacts;
  };

  findFact = (factUID: number) => {
    return this.facts.find((fact) => fact.fact_uid === factUID);
  };

  removeFact = (factUID: number) => {
    console.log("removeFact", factUID);
    this.facts = this.facts.filter((fact) => fact.fact_uid !== factUID);
  };

  removeFacts = (factUIDs: number[]) => {
    console.log("removeFacts", factUIDs);
    console.log("this.facts before ", this.facts.length);
    factUIDs.forEach((factUID) => {
      this.removeFact(factUID);
    });

    console.log("this.facts after ", this.facts.length);
  };

  //

  clearFacts = () => {
    this.facts = [];
  };

  /**
   * Rename an entity across the in-memory facts so the 3D graph's node/edge
   * labels update live (#833). Mirrors the server-side UID-filtered rename for
   * the graph-relevant name slots: lh/rh object names + rel_type_name. Replaces
   * changed fact objects (and the array) so MobX observers re-render.
   */
  renameEntity = (entityUid: number, newName: string) => {
    this.facts = this.facts.map((fact) => {
      let changed = false;
      const next: Fact = { ...fact };
      if (fact.lh_object_uid === entityUid) {
        next.lh_object_name = newName;
        changed = true;
      }
      if (fact.rh_object_uid === entityUid) {
        next.rh_object_name = newName;
        changed = true;
      }
      if (fact.rel_type_uid === entityUid) {
        next.rel_type_name = newName;
        changed = true;
      }
      return changed ? next : fact;
    });
  };

  /**
   * Apply a single-fact update (#832 re-expression) to the in-memory facts so
   * the 3D graph re-renders live when a `fact:updated` broadcast arrives. The
   * updatedFact is the full server row (RETURNING *) with any lh/rh + role swap
   * already applied; merge it over the matching fact and replace the array so
   * MobX observers (and the graph's facts→scene sync) re-render.
   */
  reExpressFact = (updatedFact: Partial<Fact> & { fact_uid: number }) => {
    this.facts = this.facts.map((fact) =>
      fact.fact_uid === updatedFact.fact_uid
        ? { ...fact, ...updatedFact }
        : fact,
    );
  };

  /**
   * Facts the environment holds, as they now read after the graph rewrote
   * them (#1377: an edit, a rename, a collection update, by anyone). Replaces
   * the ones held here, in place; never adds one, so a fact this session
   * already unloaded stays unloaded.
   */
  updateFacts = (updatedFacts: Array<Fact>) => {
    const byUid = new Map(
      (updatedFacts ?? []).map((fact) => [Number(fact.fact_uid), fact]),
    );
    if (!this.facts.some((fact) => byUid.has(Number(fact.fact_uid)))) return;
    this.facts = this.facts.map((fact) => {
      const updated = byUid.get(Number(fact.fact_uid));
      return updated ? { ...fact, ...updated } : fact;
    });
  };

  //

  addConcept = (newConcept: Concept) => {
    this.concepts.set(newConcept.uid, newConcept);
  };

  addConcepts = (newConcepts: Array<Concept>) => {
    console.log("addConcepts", newConcepts);
    newConcepts.forEach((concept) => {
      this.concepts.set(concept.uid, concept);
    });
  };

  removeConcept = (conceptUID: number) => {
    this.concepts.delete(conceptUID);
  };

  //

  getRelTypeName = (rel_type_uid: number) => {
    return this.facts.find((fact) => fact.rel_type_uid === rel_type_uid)
      ?.rel_type_name;
  };

  hasObject = (objectUID: number) => {
    return this.facts.some(
      (fact) =>
        fact.lh_object_uid === objectUID || fact.rh_object_uid === objectUID,
    );
  };
}

export default FactDataStore;
