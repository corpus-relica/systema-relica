// Focused graph integration suite; does not opt historical Viewfinder tests into a new runner.
module.exports = {
  testEnvironment: "jsdom",
  testMatch: [
    "<rootDir>/src/api/__tests__/entity-metadata.test.ts",
    "<rootDir>/src/components/__tests__/SessionGraphView.test.tsx",
    "<rootDir>/src/components/__tests__/GraphActions.test.tsx",
    "<rootDir>/src/stores/__tests__/GraphViewStore.test.ts",
    "<rootDir>/src/components/Chat/__tests__/entityLinks.test.ts",
    "<rootDir>/src/utils/__tests__/batchRejection.test.ts",
    "<rootDir>/src/pages/Modelling/__tests__/writableCollections.test.ts",
    "<rootDir>/src/pages/Collections/__tests__/collectionRules.test.ts",
    "<rootDir>/src/pages/Modelling/__tests__/pickerSettings.test.ts",
    "<rootDir>/src/hooks/__tests__/useClarity2Modelling.test.ts",
    "<rootDir>/src/pages/Modelling/payloads/__tests__/payloads.test.ts",
    "<rootDir>/src/pages/Modelling/session/__tests__/sessionValues.test.ts",
    "<rootDir>/src/hooks/__tests__/factSearchHybrid.test.ts",
    "<rootDir>/src/components/SelectionDetails/__tests__/AspectInformationPanels.test.tsx",
    "<rootDir>/src/components/SelectionDetails/KindDetails/__tests__/PhysicalObject.test.tsx",
    "<rootDir>/src/components/SelectionDetails/__tests__/StatePanels.test.tsx",
    "<rootDir>/src/components/SelectionDetails/__tests__/PanelSections.test.tsx",
    "<rootDir>/src/components/SelectionDetails/__tests__/CommonSections.test.tsx",
    "<rootDir>/src/components/SelectionDetails/__tests__/TemporalPanel.test.tsx",
    "<rootDir>/src/components/SelectionDetails/__tests__/OccurrencePanels.test.tsx",
    "<rootDir>/src/components/SelectionDetails/__tests__/RoleRelationPanels.test.tsx",
    "<rootDir>/src/components/SelectionDetails/__tests__/InformationPanels.test.tsx",
    "<rootDir>/src/components/SelectionDetails/__tests__/OtherRelations.test.tsx",
    "<rootDir>/src/components/SelectionDetails/__tests__/PhysicalObjectPanel.test.tsx",
    "<rootDir>/src/components/SelectionDetails/__tests__/useSelectionState.test.ts",
    "<rootDir>/src/pages/MethodWorkspace/__tests__/SubmitCheck.test.tsx",
    "<rootDir>/src/pages/MethodWorkspace/__tests__/DryRunPanelCommit.test.tsx",
    "<rootDir>/src/pages/MethodWorkspace/__tests__/MethodListAuthoring.test.tsx",
    "<rootDir>/src/pages/MethodWorkspace/__tests__/MethodAuthoring.test.ts",
  ],
  transform: {
    "^.+\\.tsx?$": [
      "ts-jest",
      {
        // Exercise real legacy host stores; standalone type-check remains separate.
        isolatedModules: true,
        tsconfig: {
          target: "ES2020",
          module: "CommonJS",
          jsx: "react-jsx",
          esModuleInterop: true,
          isolatedModules: true,
        },
      },
    ],
  },
  moduleNameMapper: {
    "^@relica/3d-graph-ui$": "<rootDir>/../3d-graph-ui/src/index.ts",
  },
};
