import { ProcedureRegistry } from '../procedure-registry';
import { DNCONCASP_PROCEDURE_ID, DNCONCASP_STEPS } from './dnconcaspect.steps';
import { ESTDISCASP_PROCEDURE_ID, ESTDISCASP_STEPS } from './estdiscasp.steps';
import { DNQUALASP_PROCEDURE_ID, DNQUALASP_STEPS } from './dnqualaspect.steps';
import { DNKPO_PROCEDURE_ID, DNKPO_STEPS } from './dnkpo.steps';
import { DNKR_PROCEDURE_ID, DNKR_STEPS } from './dnkr.steps';
import { DNKREL_PROCEDURE_ID, DNKREL_STEPS } from './dnkrel.steps';
import { DNKO_PROCEDURE_ID, DNKO_STEPS } from './dnko.steps';

/**
 * Register all Gellish modelling procedures with a ProcedureRegistry.
 *
 * Registration order: leaf procedures first (children before parents)
 * so that any future referential validation at registration time
 * can resolve child-procedure references.
 */
export function registerGellishProcedures(registry: ProcedureRegistry): void {
  registry
    .register(DNCONCASP_PROCEDURE_ID, DNCONCASP_STEPS)
    .register(ESTDISCASP_PROCEDURE_ID, ESTDISCASP_STEPS)
    .register(DNQUALASP_PROCEDURE_ID, DNQUALASP_STEPS)
    .register(DNKR_PROCEDURE_ID, DNKR_STEPS)
    .register(DNKREL_PROCEDURE_ID, DNKREL_STEPS)
    .register(DNKPO_PROCEDURE_ID, DNKPO_STEPS)
    .register(DNKO_PROCEDURE_ID, DNKO_STEPS);
}

export {
  DNKPO_PROCEDURE_ID,
  DNKPO_STEPS,
  DNQUALASP_PROCEDURE_ID,
  DNQUALASP_STEPS,
  ESTDISCASP_PROCEDURE_ID,
  ESTDISCASP_STEPS,
  DNCONCASP_PROCEDURE_ID,
  DNCONCASP_STEPS,
  DNKR_PROCEDURE_ID,
  DNKR_STEPS,
  DNKREL_PROCEDURE_ID,
  DNKREL_STEPS,
  DNKO_PROCEDURE_ID,
  DNKO_STEPS,
};
