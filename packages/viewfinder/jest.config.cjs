// Every *.test.ts(x) under src runs: a test file needs no list entry (#1001).
// Tests run one at a time; ts-jest compiles each file alone and does not
// type-check (that is `yarn type-check`).
module.exports = {
  testEnvironment: "jsdom",
  testMatch: ["<rootDir>/src/**/*.test.{ts,tsx}"],
  maxWorkers: 1,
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
