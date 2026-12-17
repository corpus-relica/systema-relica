import { ProcedureRegistry } from "../procedure-registry";
import { DNKA, DNKA_PROCEDURE_ID } from "./dnka.steps";
import { DNKO, DNKO_PROCEDURE_ID } from "./dnko.steps";
import { DNKPO, DNKPO_PROCEDURE_ID } from "./dnkpo.steps";
import { DNKR, DNKR_PROCEDURE_ID } from "./dnkr.steps";
import { DNKREL, DNKREL_PROCEDURE_ID } from "./dnkrel.steps";

/** Every procedure a session can run (#1164–#1168). */
export const GELLISH_PROCEDURES = [DNKPO, DNKA, DNKR, DNKREL, DNKO];

export function registerGellishProcedures(registry: ProcedureRegistry): void {
  for (const procedure of GELLISH_PROCEDURES) registry.register(procedure);
}

export {
  DNKA,
  DNKA_PROCEDURE_ID,
  DNKO,
  DNKO_PROCEDURE_ID,
  DNKPO,
  DNKPO_PROCEDURE_ID,
  DNKR,
  DNKR_PROCEDURE_ID,
  DNKREL,
  DNKREL_PROCEDURE_ID,
};
