#!/bin/bash
# Safe test runner with resource monitoring and automatic termination
# Usage: ./safe-test-runner.sh [max-memory-mb] [timeout-seconds]

MAX_MEMORY_MB=${1:-1000}  # Default 1GB max memory
TIMEOUT_SEC=${2:-60}      # Default 60 second timeout

echo "Safe Test Runner"
echo "================"
echo "Max Memory: ${MAX_MEMORY_MB}MB"
echo "Timeout: ${TIMEOUT_SEC}s"
echo ""

# Function to get memory usage of a process
get_memory_mb() {
    local pid=$1
    if kill -0 $pid 2>/dev/null; then
        ps -o rss= -p $pid 2>/dev/null | awk '{print int($1/1024)}'
    else
        echo "0"
    fi
}

# Function to monitor process
monitor_process() {
    local pid=$1
    local start_time=$(date +%s)
    
    while kill -0 $pid 2>/dev/null; do
        local current_time=$(date +%s)
        local elapsed=$((current_time - start_time))
        local memory_mb=$(get_memory_mb $pid)
        
        echo -ne "\rRunning... Time: ${elapsed}s, Memory: ${memory_mb}MB"
        
        # Check memory limit
        if [ "$memory_mb" -gt "$MAX_MEMORY_MB" ]; then
            echo ""
            echo "❌ MEMORY LIMIT EXCEEDED (${memory_mb}MB > ${MAX_MEMORY_MB}MB)"
            echo "Terminating process to prevent system freeze..."
            kill -TERM $pid 2>/dev/null
            sleep 2
            if kill -0 $pid 2>/dev/null; then
                echo "Force killing process..."
                kill -KILL $pid 2>/dev/null
            fi
            return 2
        fi
        
        # Check timeout
        if [ "$elapsed" -gt "$TIMEOUT_SEC" ]; then
            echo ""
            echo "❌ TIMEOUT EXCEEDED (${elapsed}s > ${TIMEOUT_SEC}s)"
            echo "Terminating process..."
            kill -TERM $pid 2>/dev/null
            sleep 2
            if kill -0 $pid 2>/dev/null; then
                echo "Force killing process..."
                kill -KILL $pid 2>/dev/null
            fi
            return 1
        fi
        
        sleep 1
    done
    
    echo ""
    return 0
}

# Start the test process in background
echo "Starting Jest test runner..."
npx jest --detectOpenHandles --forceExit &
TEST_PID=$!

echo "Test PID: $TEST_PID"
echo "Monitoring process (Ctrl+C to stop)..."
echo ""

# Monitor the process
monitor_process $TEST_PID
MONITOR_EXIT=$?

# Wait for the test process to finish and get its exit code
wait $TEST_PID 2>/dev/null
TEST_EXIT=$?

echo ""
echo "================"
echo "Test Results:"

if [ $MONITOR_EXIT -eq 0 ]; then
    if [ $TEST_EXIT -eq 0 ]; then
        echo "✅ Tests completed successfully!"
    else
        echo "⚠️  Tests completed but with failures (exit code: $TEST_EXIT)"
    fi
elif [ $MONITOR_EXIT -eq 1 ]; then
    echo "❌ Tests were terminated due to timeout"
elif [ $MONITOR_EXIT -eq 2 ]; then
    echo "❌ Tests were terminated due to memory limit"
fi

exit $TEST_EXIT