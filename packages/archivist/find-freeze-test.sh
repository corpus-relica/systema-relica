#!/bin/bash
# Script to systematically run each test file to find which one freezes
# Usage: ./find-freeze-test.sh

echo "Finding test files in packages/archivist..."
echo "================================"

# Find all test files
TEST_FILES=$(find src -name "*.spec.ts" -o -name "*.test.ts" | sort)

# Count total files
TOTAL=$(echo "$TEST_FILES" | wc -l)
CURRENT=0

# Results tracking
PASSED=()
FAILED=()
TIMED_OUT=()

echo "Found $TOTAL test files"
echo "================================"
echo ""

# Function to run a single test with timeout
run_test() {
    local test_file=$1
    local test_num=$2
    local total=$3
    
    echo "[$test_num/$total] Testing: $test_file"
    echo -n "Status: "
    
    # Run test with 15 second timeout
    timeout 15s npx jest "$test_file" --runInBand --detectOpenHandles --forceExit --testTimeout=5000 > /tmp/test-output.log 2>&1
    
    EXIT_CODE=$?
    
    if [ $EXIT_CODE -eq 124 ]; then
        echo "❌ TIMED OUT!"
        TIMED_OUT+=("$test_file")
        echo ">>> This test might contain the freeze issue! <<<"
        echo ""
        return 1
    elif [ $EXIT_CODE -eq 0 ]; then
        echo "✅ PASSED"
        PASSED+=("$test_file")
    else
        echo "⚠️  FAILED (exit code: $EXIT_CODE)"
        FAILED+=("$test_file")
        # Show first few lines of error
        echo "Error preview:"
        head -n 5 /tmp/test-output.log | sed 's/^/  /'
    fi
    
    echo ""
}

# Run each test
for test_file in $TEST_FILES; do
    CURRENT=$((CURRENT + 1))
    run_test "$test_file" "$CURRENT" "$TOTAL"
    
    # If we found a timeout, ask if we should continue
    if [ ${#TIMED_OUT[@]} -gt 0 ]; then
        echo "Found a test that timed out! Continue checking others? (y/n)"
        read -r response
        if [[ ! "$response" =~ ^[Yy]$ ]]; then
            break
        fi
    fi
done

# Summary
echo ""
echo "================================"
echo "TEST RUN SUMMARY"
echo "================================"
echo "Total tests: $TOTAL"
echo "✅ Passed: ${#PASSED[@]}"
echo "⚠️  Failed: ${#FAILED[@]}"
echo "❌ Timed out: ${#TIMED_OUT[@]}"
echo ""

if [ ${#TIMED_OUT[@]} -gt 0 ]; then
    echo "Tests that TIMED OUT (likely contain freeze):"
    for test in "${TIMED_OUT[@]}"; do
        echo "  - $test"
    done
    echo ""
fi

if [ ${#FAILED[@]} -gt 0 ]; then
    echo "Tests that FAILED:"
    for test in "${FAILED[@]}"; do
        echo "  - $test"
    done
    echo ""
fi

# Clean up
rm -f /tmp/test-output.log

echo "================================"
echo "Done!"