import { GraphServicePg } from '../graph/graph.service.pg';
import { GellishBaseService } from '../gellish-base/gellish-base.service';
import { CacheService } from '../cache/cache.service';
import { ConceptService } from '../concept/concept.service';
import { UIDService } from '../uid/uid.service';
import { ValidationService } from '../validation/validation.service';
import { Logger } from '@nestjs/common';

export const mockGraphService = {
  execQuery: jest.fn(),
  execWriteQuery: jest.fn(),
  transformPathResults: jest.fn(),
  transformResult: jest.fn(),
  getFactsAboveThreshold: jest.fn(),
  getKindFacts: jest.fn(),
};

export const mockGellishBaseService = {
  getSpecializationFacts: jest.fn().mockResolvedValue([]),
  getClassificationFacts: jest.fn().mockResolvedValue([]),
  getGroundingFacts: jest.fn().mockResolvedValue([]),
  getFact: jest.fn(),
  getFacts: jest.fn(),
  updateFact: jest.fn(),
};

export const mockCacheService = {
  allDescendantsOf: jest.fn().mockResolvedValue([]),
  get: jest.fn(),
  set: jest.fn(),
  del: jest.fn(),
};

export const mockConceptService = {
  getNameByUID: jest.fn(),
  getByName: jest.fn(),
};

export const mockUIDService = {
  getNewUID: jest.fn().mockResolvedValue(1000),
};

export const mockValidationService = {
  validateFact: jest.fn().mockResolvedValue({ isValid: true }),
  validateFacts: jest.fn().mockResolvedValue({ isValid: true }),
};

export const mockLogger = {
  log: jest.fn(),
  error: jest.fn(),
  warn: jest.fn(),
  debug: jest.fn(),
  verbose: jest.fn(),
};

export const commonMockProviders = [
  { provide: GraphServicePg, useValue: mockGraphService },
  { provide: GellishBaseService, useValue: mockGellishBaseService },
  { provide: CacheService, useValue: mockCacheService },
  { provide: ConceptService, useValue: mockConceptService },
  { provide: UIDService, useValue: mockUIDService },
  { provide: ValidationService, useValue: mockValidationService },
  { provide: Logger, useValue: mockLogger },
];
