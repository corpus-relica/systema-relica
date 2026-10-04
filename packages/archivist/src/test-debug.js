// Minimal test to isolate the freeze issue
// Run with: node packages/archivist/src/test-debug.js

console.log("Starting debug test...");

// Test 1: Check if convertNeo4jNode is the issue
const testConvertNeo4jNode = () => {
  console.log("Testing convertNeo4jNode...");
  const mockNode = {
    identity: 123,
    properties: {
      fact_uid: 1000,
      latest_update: { year: 2024, month: 1, day: 15 },
      some_object: { nested: "value" },
      array_value: [1, 2, 3],
    },
  };

  // We'll manually test the logic without running the actual function
  console.log("Mock node:", JSON.stringify(mockNode, null, 2));
  console.log("This would process the node properties...");
};

// Test 2: Check array/object processing
const testObjectProcessing = () => {
  console.log("\nTesting object processing...");
  const testObj = {
    properties: {
      // This could cause issues if not handled properly
      circular: null,
    },
  };
  // Create circular reference
  testObj.properties.circular = testObj;

  try {
    // This will throw if there's a circular reference
    JSON.stringify(testObj);
  } catch (e) {
    console.log("Circular reference detected - this could cause a freeze!");
    return false;
  }
  return true;
};

// Run tests
testConvertNeo4jNode();
const safe = testObjectProcessing();
console.log(
  `\nObject processing is ${safe ? "safe" : "UNSAFE - potential freeze source"}`,
);

console.log("\nDebug test completed.");
