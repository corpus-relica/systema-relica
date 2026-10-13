// Fact orientation (#1248) and a relation's readings by role, shared by
// Clarity2 and Archivist (#1109). The exceptions live in their own file so
// readings.ts can import them without a cycle: in the ESM build a cycle
// through this index ran readings.ts before the list existed, and
// Viewfinder failed to load ("Cannot access 'ORIENTATION_EXCEPTIONS'
// before initialization").
export * from "./exceptions";
export * from "./readings";
