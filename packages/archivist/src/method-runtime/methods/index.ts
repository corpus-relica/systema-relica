export { addQualifiedAspectMethod } from './add-qualified-aspect.method';
export { addQuantitativeAspectMethod } from './add-quantitative-aspect.method';
export { connectMethod } from './connect.method';
export { makePartOfMethod } from './make-part-of.method';
export { putInMethod } from './put-in.method';
export { locateMethod } from './locate.method';
export { addParticipantMethod } from './add-participant.method';
export { createKindMethods } from './create-kind.method';
export { createMethod } from './create.method';
export { disconnectMethod } from './disconnect.method';
export { removePartMethod } from './remove-part.method';
export { takeOutMethod } from './take-out.method';
export { removeParticipantMethod } from './remove-participant.method';
export { removeFromLocationMethod } from './remove-from-location.method';
export { removeAspectMethod } from './remove-aspect.method';
export { createOccurrenceMethod } from './create-occurrence.method';
export { setOccurrencePeriodMethod } from './set-occurrence-period.method';
export { setOccurrencePointMethod } from './set-occurrence-point.method';
export { setOccurrenceBeginMethod } from './set-occurrence-begin.method';
export { setOccurrenceEndMethod } from './set-occurrence-end.method';
export { enterStateMethod, enterStateAtMethod } from './enter-state.method';
export { transitionStateMethod } from './transition-state.method';
export { exitStateMethod } from './exit-state.method';
export { endStateMethod } from './end-state.method';
export { changeIntoMethod } from './change-into.method';
export { transitionToMethod } from './transition-to.method';
export { relateCauseMethod } from './relate-cause.method';
export { unrelateCauseMethod } from './unrelate-cause.method';
export { occursAfterMethod } from './occurs-after.method';
export { causeBeginOfMethod } from './cause-begin-of.method';
export { causeEndOfMethod } from './cause-end-of.method';
export { causedByBeginMethod } from './caused-by-begin.method';
export { causedByEndMethod } from './caused-by-end.method';
export { isTriggeringOfMethod } from './is-triggering-of.method';
export { isTriggeredByMethod } from './is-triggered-by.method';
export { isInitiatingMethod } from './is-initiating.method';
export { subjectToMethod } from './subject-to.method';
export { addPartMethod } from './add-part.method';
export { addInvolvementOccurrenceMethod } from './add-involvement-occurrence.method';
export { addInvolvementPhysicalObjectMethod } from './add-involvement-physical-object.method';
export { removeInvolvementOccurrenceMethod } from './remove-involvement-occurrence.method';
export { removeInvolvementPhysicalObjectMethod } from './remove-involvement-physical-object.method';
export { getConnectedMethod } from './get-connected.method';
export { getConnectionsMethod } from './get-connections.method';
export { getWholesMethod } from './get-wholes.method';
export { getPartsMethod } from './get-parts.method';
export { getContainersMethod } from './get-containers.method';
export { getContainedMethod } from './get-contained.method';
export { getLocationMethod } from './get-location.method';
export { getLocatedMethod } from './get-located.method';
export { getAspectsMethod } from './get-aspects.method';
export { getParticipantsMethod } from './get-participants.method';
export { getEntityMethod } from './get-entity.method';
export { getKindMethod } from './get-kind.method';
export { getSupertypesMethod } from './get-supertypes.method';
export { getSubtypesMethod } from './get-subtypes.method';

// Temporal / causal read methods (#694)
export { getStatesMethod } from './get-states.method';
export { getOccurrencesForMethod } from './get-occurrences-for.method';
export { getStateOccupantMethod } from './get-state-occupant.method';
export { getTransitionSuccessorsMethod } from './get-transition-successors.method';
export { getTransitionPredecessorsMethod } from './get-transition-predecessors.method';
export { getCausesMethod } from './get-causes.method';
export { getEffectsMethod } from './get-effects.method';
export { getSuccessorOccurrencesMethod } from './get-successor-occurrences.method';
export { getPredecessorOccurrencesMethod } from './get-predecessor-occurrences.method';
export { getInvolvementsMethod } from './get-involvements.method';
export { getPeriodMethod } from './get-period.method';
export { getPointMethod } from './get-point.method';

// Point-in-time interning (#725)
export { findOrCreatePointMethod } from './find-or-create-point.method';

// Period-in-time write methods (#726)
export { openPeriodMethod } from './open-period.method';
export { closePeriodMethod } from './close-period.method';

// Compound temporal anchor methods — Vantage-API aliases (#737)
export { anchorAtPointMethod } from './anchor-at-point.method';
export { anchorWithPeriodMethod } from './anchor-with-period.method';
export { anchorBeginMethod } from './anchor-begin.method';
export { anchorEndMethod } from './anchor-end.method';
