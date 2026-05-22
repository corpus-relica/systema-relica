import { parseMethodDSL } from '../../dsl/method-dsl-parser';
import { DSLReturnStep } from '../../method-runtime.types';

import { getStatesMethod } from '../get-states.method';
import { getOccurrencesForMethod } from '../get-occurrences-for.method';
import { getStateOccupantMethod } from '../get-state-occupant.method';
import { getTransitionSuccessorsMethod } from '../get-transition-successors.method';
import { getTransitionPredecessorsMethod } from '../get-transition-predecessors.method';
import { getCausesMethod } from '../get-causes.method';
import { getEffectsMethod } from '../get-effects.method';
import { getSuccessorOccurrencesMethod } from '../get-successor-occurrences.method';
import { getPredecessorOccurrencesMethod } from '../get-predecessor-occurrences.method';
import { getInvolvementsMethod } from '../get-involvements.method';
import { getPeriodMethod } from '../get-period.method';
import { getPointMethod } from '../get-point.method';

const PHYSICAL_OBJECT_UID = 730044;
const STATE_UID = 790123;
const OCCURRENCE_UID = 193671;

describe('Temporal / causal read method definitions (#694)', () => {
  type Direction = 'forward' | 'reverse';

  const singleHops: Array<{
    label: string;
    method: any;
    kindUid: number;
    relUid: number | string;
    direction: Direction;
    paramNames?: string[];
  }> = [
    { label: 'getStates', method: getStatesMethod, kindUid: PHYSICAL_OBJECT_UID, relUid: 5448, direction: 'forward' },
    { label: 'getOccurrencesFor', method: getOccurrencesForMethod, kindUid: PHYSICAL_OBJECT_UID, relUid: '$involvementRelUid', direction: 'reverse', paramNames: ['involvementRelUid'] },
    { label: 'getStateOccupant', method: getStateOccupantMethod, kindUid: STATE_UID, relUid: 5448, direction: 'reverse' },
    { label: 'getTransitionSuccessors', method: getTransitionSuccessorsMethod, kindUid: STATE_UID, relUid: 1199, direction: 'forward' },
    { label: 'getTransitionPredecessors', method: getTransitionPredecessorsMethod, kindUid: STATE_UID, relUid: 1199, direction: 'reverse' },
    { label: 'getCauses', method: getCausesMethod, kindUid: STATE_UID, relUid: 1922, direction: 'forward' },
    { label: 'getEffects', method: getEffectsMethod, kindUid: STATE_UID, relUid: 1922, direction: 'reverse' },
    { label: 'getSuccessorOccurrences', method: getSuccessorOccurrencesMethod, kindUid: OCCURRENCE_UID, relUid: 1388, direction: 'reverse' },
    { label: 'getPredecessorOccurrences', method: getPredecessorOccurrencesMethod, kindUid: OCCURRENCE_UID, relUid: 1388, direction: 'forward' },
    { label: 'getInvolvements', method: getInvolvementsMethod, kindUid: OCCURRENCE_UID, relUid: '$involvementRelUid', direction: 'forward', paramNames: ['involvementRelUid'] },
  ];

  describe.each(singleHops)(
    '$label',
    ({ label, method, kindUid, relUid, direction, paramNames = [] }) => {
      it('has the correct method name', () => {
        expect(method.name).toBe(label);
      });

      it(`is registered on kind ${kindUid}`, () => {
        expect(method.kindUid).toBe(kindUid);
      });

      it(`declares params: ${paramNames.join(',') || 'none'}`, () => {
        expect(method.params).toHaveLength(paramNames.length);
        for (const name of paramNames) {
          const p = method.params.find((p: any) => p.name === name)!;
          expect(p).toBeDefined();
          expect(p.required).toBe(true);
          expect(p.type).toBe('number');
        }
      });

      it('parses as one scalar ref + one query binding + return step', () => {
        const parsed = parseMethodDSL(method.definition);
        expect(parsed.bindings).toHaveLength(2); // entity ref + query
        expect(parsed.steps).toHaveLength(1);
        expect(parsed.steps[0].type).toBe('return');
      });

      it(`queries relation ${relUid} in the ${direction} direction`, () => {
        const parsed = parseMethodDSL(method.definition);
        const queryBinding = parsed.bindings.find((b) => b.type === 'query');
        expect(queryBinding).toBeDefined();
        expect((queryBinding as any).pattern.relUid).toBe(relUid);
        if (direction === 'forward') {
          expect((queryBinding as any).pattern.lh).not.toBe('*');
          expect((queryBinding as any).pattern.rh).toBe('*');
        } else {
          expect((queryBinding as any).pattern.lh).toBe('*');
          expect((queryBinding as any).pattern.rh).not.toBe('*');
        }
      });

      it('returns the $results variable', () => {
        const parsed = parseMethodDSL(method.definition);
        const returnStep = parsed.steps[0] as DSLReturnStep;
        expect(returnStep.entries).toEqual([{ key: 'results', ref: '$results' }]);
      });
    },
  );

  // ===================================================================
  // Multi-hop: getPeriod
  // ===================================================================

  describe('getPeriod (multi-hop)', () => {
    it('has correct name and kindUid', () => {
      expect(getPeriodMethod.name).toBe('getPeriod');
      expect(getPeriodMethod.kindUid).toBe(OCCURRENCE_UID);
    });

    it('takes no params', () => {
      expect(getPeriodMethod.params).toHaveLength(0);
    });

    it('parses with 5 sequential query bindings threading prior results', () => {
      const parsed = parseMethodDSL(getPeriodMethod.definition);
      const queryBindings = parsed.bindings.filter((b) => b.type === 'query');
      expect(queryBindings).toHaveLength(5);

      const [periods, startPoints, startValues, endPoints, endValues] =
        queryBindings as any[];

      // Hop 1: $occ > 4872 > *
      expect(periods.name).toBe('$periods');
      expect(periods.pattern.relUid).toBe(4872);
      expect(periods.pattern.lh).toBe('$occ');
      expect(periods.pattern.rh).toBe('*');

      // Hop 2: $periods > 1384 > * (fan-out from prior query result)
      expect(startPoints.name).toBe('$startPoints');
      expect(startPoints.pattern.relUid).toBe(1384);
      expect(startPoints.pattern.lh).toBe('$periods');
      expect(startPoints.pattern.rh).toBe('*');

      // Hop 3: $startPoints > 5025 > *
      expect(startValues.name).toBe('$startValues');
      expect(startValues.pattern.relUid).toBe(5025);
      expect(startValues.pattern.lh).toBe('$startPoints');

      // Hop 4: $periods > 1281 > *
      expect(endPoints.name).toBe('$endPoints');
      expect(endPoints.pattern.relUid).toBe(1281);
      expect(endPoints.pattern.lh).toBe('$periods');

      // Hop 5: $endPoints > 5025 > *
      expect(endValues.name).toBe('$endValues');
      expect(endValues.pattern.relUid).toBe(5025);
      expect(endValues.pattern.lh).toBe('$endPoints');
    });

    it('returns all five result bags', () => {
      const parsed = parseMethodDSL(getPeriodMethod.definition);
      const returnStep = parsed.steps[0] as DSLReturnStep;
      expect(returnStep.entries).toEqual([
        { key: 'periods', ref: '$periods' },
        { key: 'startPoints', ref: '$startPoints' },
        { key: 'startValues', ref: '$startValues' },
        { key: 'endPoints', ref: '$endPoints' },
        { key: 'endValues', ref: '$endValues' },
      ]);
    });
  });

  // ===================================================================
  // Multi-hop: getPoint (via 4800 direct-point model)
  // ===================================================================

  describe('getPoint (multi-hop)', () => {
    it('has correct name and kindUid', () => {
      expect(getPointMethod.name).toBe('getPoint');
      expect(getPointMethod.kindUid).toBe(OCCURRENCE_UID);
    });

    it('takes no params', () => {
      expect(getPointMethod.params).toHaveLength(0);
    });

    it('parses with 2 sequential query bindings via 4800', () => {
      const parsed = parseMethodDSL(getPointMethod.definition);
      const queryBindings = parsed.bindings.filter((b) => b.type === 'query');
      expect(queryBindings).toHaveLength(2);

      const [points, values] = queryBindings as any[];
      expect(points.name).toBe('$points');
      expect(points.pattern.relUid).toBe(4800);
      expect(points.pattern.lh).toBe('$occ');
      expect(points.pattern.rh).toBe('*');

      expect(values.name).toBe('$values');
      expect(values.pattern.relUid).toBe(5025);
      expect(values.pattern.lh).toBe('$points');
    });

    it('returns $points, $values', () => {
      const parsed = parseMethodDSL(getPointMethod.definition);
      const returnStep = parsed.steps[0] as DSLReturnStep;
      expect(returnStep.entries).toEqual([
        { key: 'points', ref: '$points' },
        { key: 'values', ref: '$values' },
      ]);
    });
  });
});
