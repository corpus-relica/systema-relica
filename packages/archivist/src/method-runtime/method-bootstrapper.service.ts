import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { MethodRegistry } from './method-registry';
import { MethodDefinition } from './method-runtime.types';
import {
  addQualifiedAspectMethod,
  addQuantitativeAspectMethod,
  connectMethod,
  makePartOfMethod,
  putInMethod,
  locateMethod,
  addParticipantMethod,
  createKindMethods,
  createMethod,
  disconnectMethod,
  removePartMethod,
  takeOutMethod,
  removeParticipantMethod,
  removeFromLocationMethod,
  removeAspectMethod,
  createEventMethod,
  createOccurrenceMethod,
  setOccurrencePeriodMethod,
  setOccurrencePointMethod,
  setOccurrenceBeginMethod,
  setOccurrenceEndMethod,
  enterStateMethod,
  enterStateAtMethod,
  transitionStateMethod,
  exitStateMethod,
  relateCauseMethod,
  unrelateCauseMethod,
  addInvolvementOccurrenceMethod,
  addInvolvementPhysicalObjectMethod,
  removeInvolvementOccurrenceMethod,
  removeInvolvementPhysicalObjectMethod,
  getConnectedMethod,
  getConnectionsMethod,
  getWholesMethod,
  getPartsMethod,
  getContainersMethod,
  getContainedMethod,
  getLocationMethod,
  getLocatedMethod,
  getAspectsMethod,
  getParticipantsMethod,
  getEntityMethod,
  getKindMethod,
  getSupertypesMethod,
  getSubtypesMethod,
  getStatesMethod,
  getOccurrencesForMethod,
  getStateOccupantMethod,
  getTransitionSuccessorsMethod,
  getTransitionPredecessorsMethod,
  getCausesMethod,
  getEffectsMethod,
  getSuccessorOccurrencesMethod,
  getPredecessorOccurrencesMethod,
  getInvolvementsMethod,
  getPeriodMethod,
  getPointMethod,
} from './methods';

/** State quintessential root UID — for dual-registration of aspect methods (#689). */
const STATE_UID = 790123;

/** Occurrence root UID — for registering occurrence-specific methods (#690). */
const OCCURRENCE_UID = 193671;

/** Ontology root — for universal method registration (#669, #690). */
const ANYTHING_UID = 730000;

/**
 * Aspect methods registered on both Physical Object (their default kindUid)
 * and State (790123). State entities need the same aspect machinery to support
 * temporal aspects per epic #686 — the DSL bodies are kind-agnostic so we
 * register the same definition under both kinds via spread-override.
 */
const ASPECT_METHODS: MethodDefinition[] = [
  addQualifiedAspectMethod,
  addQuantitativeAspectMethod,
  removeAspectMethod,
  getAspectsMethod,
];

/**
 * Registers all built-in method definitions at module startup.
 * Add new methods as one-liner register() calls in onModuleInit().
 */
@Injectable()
export class MethodBootstrapper implements OnModuleInit {
  private readonly logger = new Logger(MethodBootstrapper.name);

  constructor(private readonly registry: MethodRegistry) {}

  onModuleInit() {
    this.logger.log('Registering built-in methods...');

    // Aspect methods — registered on both Physical Object and State (#689)
    for (const m of ASPECT_METHODS) {
      this.registry.register(m);
      this.registry.register({ ...m, kindUid: STATE_UID });
    }

    this.registry.register(connectMethod);
    this.registry.register(makePartOfMethod);
    this.registry.register(putInMethod);
    this.registry.register(locateMethod);
    this.registry.register(addParticipantMethod);
    for (const method of createKindMethods) {
      this.registry.register(method);
    }
    this.registry.register(createMethod);
    // create also on Occurrence (#690) — symmetry with Physical Object
    this.registry.register({ ...createMethod, kindUid: OCCURRENCE_UID });
    // create also on anything (#690) — lineage walks from aspect-rooted kinds
    // (period-in-time 2064, point-in-time 550023) need to reach `create` for
    // `invoke: create(...)` dispatch from inside setOccurrencePeriod/Point.
    this.registry.register({ ...createMethod, kindUid: ANYTHING_UID });

    // Atomic occurrence write methods (#690)
    this.registry.register(createOccurrenceMethod);
    this.registry.register(setOccurrencePeriodMethod);
    this.registry.register(setOccurrencePointMethod);

    // State-write helpers (#692) — registered on BOTH Occurrence and State.
    // State is a separate quintessential root (not a subtype of Occurrence),
    // so invoke: from a State-dispatched method (transitionState/exitState)
    // cannot reach Occurrence-only registrations via the lineage walk.
    const OCCURRENCE_BEGIN_END_METHODS: MethodDefinition[] = [
      setOccurrenceBeginMethod,
      setOccurrenceEndMethod,
    ];
    for (const m of OCCURRENCE_BEGIN_END_METHODS) {
      this.registry.register(m); // kindUid: 193671 in definition
      this.registry.register({ ...m, kindUid: STATE_UID });
    }

    // State lifecycle write methods — Physical Object side (#692)
    this.registry.register(enterStateMethod);
    this.registry.register(enterStateAtMethod);

    // State lifecycle write methods — State side (#692)
    this.registry.register(transitionStateMethod);
    this.registry.register(exitStateMethod);

    // Causal write methods — State side (#693). Occurrence (193671) is a
    // subtype of State (790123), so dispatch reaches these methods from
    // occurrence entities via the supertype walk — no dual registration.
    this.registry.register(relateCauseMethod);
    this.registry.register(unrelateCauseMethod);

    // Dual-perspective involvement methods (#691) — same name, registered on both sides
    this.registry.register(addInvolvementOccurrenceMethod);
    this.registry.register(addInvolvementPhysicalObjectMethod);
    this.registry.register(removeInvolvementOccurrenceMethod);
    this.registry.register(removeInvolvementPhysicalObjectMethod);

    this.registry.register(disconnectMethod);
    this.registry.register(removePartMethod);
    this.registry.register(takeOutMethod);
    this.registry.register(removeParticipantMethod);
    this.registry.register(removeFromLocationMethod);
    this.registry.register(createEventMethod);

    // Read methods — direction pairs
    this.registry.register(getConnectedMethod);
    this.registry.register(getConnectionsMethod);
    this.registry.register(getWholesMethod);
    this.registry.register(getPartsMethod);
    this.registry.register(getContainersMethod);
    this.registry.register(getContainedMethod);
    this.registry.register(getLocationMethod);
    this.registry.register(getLocatedMethod);

    // Read methods — single direction
    this.registry.register(getParticipantsMethod);

    // Read methods — universal (root inherited)
    this.registry.register(getEntityMethod);
    this.registry.register(getKindMethod);
    this.registry.register(getSupertypesMethod);
    this.registry.register(getSubtypesMethod);

    // Temporal / causal read methods (#694)
    // Physical Object side
    this.registry.register(getStatesMethod);
    this.registry.register(getOccurrencesForMethod);
    // State side — cause/effect single-mount reaches Occurrence via supertype walk (#693 pattern)
    this.registry.register(getStateOccupantMethod);
    this.registry.register(getTransitionSuccessorsMethod);
    this.registry.register(getTransitionPredecessorsMethod);
    this.registry.register(getCausesMethod);
    this.registry.register(getEffectsMethod);
    // Occurrence side
    this.registry.register(getSuccessorOccurrencesMethod);
    this.registry.register(getPredecessorOccurrencesMethod);
    this.registry.register(getInvolvementsMethod);
    this.registry.register(getPeriodMethod);
    this.registry.register(getPointMethod);

    this.logger.log('Method registration complete');
  }
}
