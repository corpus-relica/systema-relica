import { Injectable, Inject, forwardRef } from '@nestjs/common';

import { ANYTHING, APPLICATION_CONTEXT } from '../bootstrapping';
import { EntityRetrievalService } from '../entity-retrieval/entity-retrieval.service';
import { GellishBaseService } from '../gellish-base/gellish-base.service';

@Injectable()
export class ValidationService {
  constructor(
    @Inject(forwardRef(() => EntityRetrievalService))
    private readonly entityRetrievalService: EntityRetrievalService,
    private readonly gellishBaseService: GellishBaseService,
  ) {}

  async canPlayRoleP(entity_uid, role_uid) {
    const isTempUID = this.isTempUID(entity_uid);
    if (isTempUID) {
      // if the entity_uid is a temporary UID, we assume it can play any role
      // this is because temporary UIDs are usually used for new entities being created
      return true;
    }
    const type = await this.entityRetrievalService.getEntityType(entity_uid);

    let kind_uid;
    if (type === 'individual') {
      const classFact =
        await this.gellishBaseService._getClassificationFactInternal(entity_uid);
      kind_uid = classFact[0].rh_object_uid;
    } else if (type === 'qualification') {
      const qualFact =
        await this.gellishBaseService._getQualificationFactInternal(entity_uid);
      kind_uid = qualFact[0].rh_object_uid;
    } else {
      kind_uid = entity_uid;
    }

    // get possibleRolePlayers for role_uid
    const possibleRolePlayers =
      await this.gellishBaseService.getPossibleRolePlayers(role_uid);
    console.log(
      'possibleRolePlayers:',
      possibleRolePlayers,
      role_uid,
      kind_uid,
    );
    let idx = 0;
    while (idx < possibleRolePlayers.length) {
      const _rp_name = possibleRolePlayers[idx].lh_object_name;
      const rp_uid = possibleRolePlayers[idx].lh_object_uid;
      if (rp_uid === ANYTHING || rp_uid === kind_uid) {
        return true;
      }
      const sh =
        await this.gellishBaseService._getSpecializationHierarchyInternal(kind_uid);
      const isSubtypeOfRolePlayer = sh.facts.reduce((memo, fact) => {
        return memo || fact.rh_object_uid === rp_uid;
      }, false);
      if (isSubtypeOfRolePlayer) return true;
      idx++;
    }

    return false;
  }

  async validateUIDNamePair(uid, name) {
    console.log('validateUIDNamePair:', uid, name);
    // realistically we need to check if uid is a Kind or an Individual first
    // for now we assume it's a Kind
    const names = await this.gellishBaseService.getNames(parseInt(uid));
    console.log('names:', names);
    return names.includes(name);
  }

  async validateValidityContext(valid_ctx_uid, valid_ctx_name) {
    console.log('validateValidityContext:', valid_ctx_uid, valid_ctx_name);
    // -- valid_ctx does not need to be defined, but if it is both uid and name must be defined
    if (
      (valid_ctx_uid !== '' && valid_ctx_name === '') ||
      (valid_ctx_uid === '' && valid_ctx_name !== '')
    ) {
      return {
        isValid: false,
        message:
          'valid_ctx_name must be defined if valid_ctx_uid is defined, and vice versa',
      };
    } else if (
      valid_ctx_uid !== undefined &&
      valid_ctx_name !== undefined &&
      valid_ctx_uid !== '' &&
      valid_ctx_name !== ''
    ) {
      // -- if ctx name and uid are defined they must match
      const ctxNameAndUIDAlign = await this.validateUIDNamePair(
        valid_ctx_uid,
        valid_ctx_name,
      );
      if (!ctxNameAndUIDAlign) {
        return {
          isValid: false,
          message: 'valid_ctx_uid and valid_ctx_name do not align',
        };
      }
      // -- if ctx name and uid are defined they must be a valid context
      const isAppCtx = await this.isClassifiedAsP(
        valid_ctx_uid,
        APPLICATION_CONTEXT,
      );
      if (!isAppCtx) {
        return {
          isValid: false,
          message:
            'valid_ctx_uid must be a valid application context (' +
            APPLICATION_CONTEXT +
            ')',
        };
      }
    }

    return {
      isValid: true,
      message: '',
    };
  }

  private isTempUID(uid) {
    // Check if the UID is a temporary one (1-99)
    const uidInt = parseInt(uid);
    return uidInt >= 1 && uidInt <= 99;
  }

  async simpleValidateBinaryFact(fact) {
    const {
      lh_object_uid,
      lh_object_name,
      rh_object_uid,
      rh_object_name,
      rel_type_uid,
      rel_type_name,
      valid_ctx_uid,
      valid_ctx_name,
      _reference,
    } = fact;
    console.log('simpleValidateBinaryFact:');
    console.log(fact);
    console.log(
      lh_object_uid,
      ', ',
      lh_object_name,
      ', ',
      rel_type_uid,
      ', ',
      rel_type_name,
      ', ',
      rh_object_uid,
      ', ',
      rh_object_name,
      ', ',
      valid_ctx_uid,
      ', ',
      valid_ctx_name,
    );

    // Determine if UIDs are unknown
    const LHUnknownUID = this.isTempUID(lh_object_uid);
    const RHUnknownUID = this.isTempUID(rh_object_uid);

    // Check necessary fields are defined
    if (rh_object_uid === '' || rel_type_uid === '' || lh_object_uid === '') {
      return {
        isValid: false,
        message: 'all fields must be filled',
      };
    }

    // Check Validity Context
    const validityContext = await this.validateValidityContext(
      valid_ctx_uid,
      valid_ctx_name,
    );
    if (!validityContext.isValid) {
      return validityContext;
    }

    // Check if LH UID is in the date range (15,000,000 - 30,000,000)
    const lhUidInt = parseInt(lh_object_uid);
    const isDateUID = lhUidInt >= 15000000 && lhUidInt <= 30000000;

    // Special handling for date entities
    let validLHUIDNamePair;
    if (isDateUID) {
      // For date UIDs, we accept either format:
      // 1. UID as string (e.g., "20250728") - legacy format
      // 2. Readable MM/DD/YYYY format (e.g., "07/28/2025") - new format
      const uidAsString = lh_object_uid.toString();
      const isLegacyFormat = lh_object_name === uidAsString;

      // Check if it's readable format by trying to parse MM/DD/YYYY
      let isReadableFormat = false;
      if (!isLegacyFormat && lh_object_name.includes('/')) {
        const dateParts = lh_object_name.split('/');
        if (dateParts.length === 3) {
          const month = dateParts[0].padStart(2, '0');
          const day = dateParts[1].padStart(2, '0');
          const year = dateParts[2];
          const expectedUID = parseInt(year + month + day);
          isReadableFormat = expectedUID === parseInt(lh_object_uid);
        }
      }

      validLHUIDNamePair = isLegacyFormat || isReadableFormat;

      // Also verify we're classifying it as a date or subtype of date
      if (parseInt(rel_type_uid) === 1225) {
        // "is classified as"
        // Check if rh_object_uid is date (550571) or a subtype of date
        // For now, we'll accept 550571 (date) directly
        if (parseInt(rh_object_uid) !== 550571) {
          // TODO: Check if rh_object_uid is a subtype of date
          console.log('Warning: Date UID being classified as non-date type');
        }
      }
    } else {
      // Regular validation for non-date UIDs
      validLHUIDNamePair = LHUnknownUID
        ? true
        : await this.validateUIDNamePair(lh_object_uid, lh_object_name);
    }

    const validRelUIDNamePair = await this.validateUIDNamePair(
      rel_type_uid,
      rel_type_name,
    );

    const validRHUIDNamePair = RHUnknownUID
      ? true
      : await this.validateUIDNamePair(rh_object_uid, rh_object_name);

    if (!validLHUIDNamePair && !(rel_type_uid === 1981)) {
      return {
        isValid: false,
        message: 'lh_object_uid and lh_object_name do not match',
      };
    }
    if (!validRelUIDNamePair) {
      return {
        isValid: false,
        message: 'rel_type_uid and rel_type_name do not match',
      };
    }
    if (!validRHUIDNamePair) {
      return {
        isValid: false,
        message: 'rh_object_uid and rh_object_name do not match',
      };
    }

    // Check for and deal with unkown UIDs case
    // don't accept unkown UIDs in the rh_uid position
    // addendum 2024-05-26: DO accept unkown UIDs in the rh_uid position
    // TODO: make sure (elsewhere) that we make sure that the RHUnknownUID is
    // defined earlier in the (presumed) set of facts to be transacted into the knowledge graph
    // if (RHUnknownUID) {
    //   return {
    //     isValid: false,
    //     message: 'Right hand side must be a UID of a known entity',
    //   };
    // }

    // DO accept unkown UIDs in the lh_uid position
    // if (LHUnknownUID) {
    //   // but only if the relation is 'is classified as a', 'is a specialization of', or 'is a qualification of'
    //   if (
    //     rel_type_uid !== 1146 && // 'is a specialization of'
    //     rel_type_uid !== 1225 && // 'is classified as a '
    //     rel_type_uid !== 1726 && // 'is a qualification of'
    //     rel_type_uid !== 1981 && // 'is a synonym of'
    //     rel_type_uid !== 1982 && // 'is an abbreviation of'
    //     rel_type_uid !== 1983 && // 'is a code for'
    //     rel_type_uid !== 4691 // 'is a translation of'
    //   ) {
    //     return {
    //       isValid: false,
    //       message:
    //         "unkown UIDs can only be used with 'is classified as a ', 'is a specialization of', 'is a qulification of', 'is a synonym of', 'is an abbreviation of', 'is a code for', and 'is a translation of' relations",
    //     };
    //   }
    //   // further validation here...
    //   // for instance, check if rh_uid is a valid UID (in the database)
    //   // if rh_uid aligns with rh_name
    //   // if rel_type_uid aligns with rel_type_name
    //   // maybe check if lh_name already exists in db and throw warning if it does
    //   return {
    //     isValid: true,
    //     message: '',
    //   };
    // }

    let message = '';
    // use rel_type_uid to find required roles 1 & 2
    const role1 = await this.gellishBaseService.getRequiredRole1(
      parseInt(rel_type_uid),
    );
    const role2 = await this.gellishBaseService.getRequiredRole2(
      parseInt(rel_type_uid),
    );

    console.log('!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!');
    console.log('role1:', role1.rh_object_name);
    console.log('role2:', role2.rh_object_name);
    console.log('isDateUID:', isDateUID);
    console.log('LHUnknownUID:', LHUnknownUID);
    console.log('parseInt(rel_type_uid):', parseInt(rel_type_uid) === 1225);

    // Special handling for date entities and unknown UIDs in role validation
    let foo;
    if (isDateUID && parseInt(rel_type_uid) === 1225) {
      // For date entities being classified as dates, skip role validation
      // Date entities can play the role of "classified individual thing" by definition
      foo = true;
    } else if (LHUnknownUID && parseInt(rel_type_uid) === 1225) {
      // For unknown UIDs (1-99) being established with "is classified as" relation,
      // skip role validation as we're creating new entities
      foo = true;
    } else {
      foo = await this.canPlayRoleP(
        parseInt(lh_object_uid),
        role1.rh_object_uid,
      );
    }

    message += !foo
      ? `(${lh_object_name}) can't play role1 (${role1.rh_object_name}) of relation (${rel_type_name}).  `
      : '';

    console.log('foo:', foo);
    const bar = await this.canPlayRoleP(
      parseInt(rh_object_uid),
      role2.rh_object_uid,
    );
    console.log('bar:', bar);
    message += !bar
      ? `(${rh_object_name}) can't play role2 (${role2.rh_object_name}) of relation (${rel_type_name}).`
      : '';
    return {
      isValid: foo && bar,
      message,
    };
  }

  ///-------------------------------------------------------------------------

  // This function is declared as async, meaning it returns a Promise and can contain 'await' expressions.
  async isClassifiedAsP(indvUID, kindUID) {
    // Call the getClassificationFact function with indvUID as an argument.
    // This function is awaited, meaning execution will pause until the Promise it returns is resolved.
    const classificationFacts =
      await this.gellishBaseService._getClassificationFactInternal(indvUID);

    // Check if a classification fact was found (array with at least one element).
    if (classificationFacts && classificationFacts.length > 0) {
      const { rh_object_uid } = classificationFacts[0];

      // Check if rh_object_uid is equal to kindUID.
      if (rh_object_uid === kindUID) {
        // If they are equal, the function returns true.
        return true;
      }

      // Call the getSpecializationHierarchy function with rh_object_uid as an argument.
      // This function is awaited, meaning execution will pause until the Promise it returns is resolved.
      const specializationHierarchy =
        await this.gellishBaseService._getSpecializationHierarchyInternal(rh_object_uid);

      // Check if a specialization hierarchy was found (i.e., if specializationHierarchy is truthy).
      if (specializationHierarchy) {
        // Map the specializationHierarchy array to an array of lh_object_uid values.
        // Then, check if kindUID is included in this array.
        // If kindUID is found in the array, the function returns true.
        const list = specializationHierarchy.facts.map(
          (rel) => rel.lh_object_uid,
        );
        return list.includes(kindUID);
      }
    }

    // If no classification fact was found, or if rh_object_uid was not equal to kindUID
    // and no specialization hierarchy was found or kindUID was not in the specialization hierarchy, the function returns false.
    return false;
  }
}
