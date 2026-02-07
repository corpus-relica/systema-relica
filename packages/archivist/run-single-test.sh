#!/bin/bash
# Script to run a single test file with timeout protection
# Usage: ./run-single-test.sh <test-file>

if [ -z "$1" ]; then
    echo "Usage: ./run-single-test.sh <test-file>"
    echo "Example: ./run-single-test.sh src/graph/graph.service.spec.ts"
    exit 1
fi

TEST_FILE=$1
TIMEOUT=10s

echo "Running test: $TEST_FILE"
echo "Timeout: $TIMEOUT"
echo "---"

# Run the test with timeout
timeout $TIMEOUT npx jest "$TEST_FILE" --runInBand --detectOpenHandles --forceExit --testTimeout=5000

EXIT_CODE=$?

if [ $EXIT_CODE -eq 124 ]; then
    echo ""
    echo "TEST TIMED OUT AFTER $TIMEOUT!"
    echo "This test might contain an infinite loop."
    exit 1
elif [ $EXIT_CODE -ne 0 ]; then
    echo ""
    echo "Test failed with exit code: $EXIT_CODE"
    exit $EXIT_CODE
else
    echo ""
    echo "Test completed successfully!"
    exit 0
fi