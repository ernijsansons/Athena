#!/bin/bash

# Athena V2 - Deployment Verification Tests
# Run this after deploying all services

echo "🧪 Athena V2 - Deployment Verification Tests"
echo "============================================="
echo ""

# Configuration - UPDATE THESE
SUBDOMAIN="YOUR_SUBDOMAIN"
ADMIN_SECRET="YOUR_ADMIN_SECRET"

BASE_URL_MEMORY="https://athena-memory.${SUBDOMAIN}.workers.dev"
BASE_URL_LLM="https://athena-llm.${SUBDOMAIN}.workers.dev"
BASE_URL_WEB="https://athena-web.${SUBDOMAIN}.workers.dev"
BASE_URL_JOBS="https://athena-jobs.${SUBDOMAIN}.workers.dev"
BASE_URL_AGENTS="https://athena-agents.${SUBDOMAIN}.workers.dev"
BASE_URL_CORE="https://athena-core.${SUBDOMAIN}.workers.dev"

PASSED=0
FAILED=0

# Helper function
test_endpoint() {
  local name=$1
  local url=$2
  local method=$3
  local data=$4
  local expected=$5

  echo -n "Testing $name... "

  if [ "$method" = "POST" ]; then
    response=$(curl -s -X POST "$url" \
      -H "Content-Type: application/json" \
      -H "Authorization: Bearer $ADMIN_SECRET" \
      -d "$data")
  else
    response=$(curl -s "$url" -H "Authorization: Bearer $ADMIN_SECRET")
  fi

  if echo "$response" | grep -q "$expected"; then
    echo "✅ PASS"
    ((PASSED++))
  else
    echo "❌ FAIL"
    echo "   Response: $response"
    ((FAILED++))
  fi
}

echo "1️⃣  Testing athena-memory..."
test_endpoint \
  "Health check" \
  "$BASE_URL_MEMORY/health" \
  "GET" \
  "" \
  "healthy"

test_endpoint \
  "D1 Query" \
  "$BASE_URL_MEMORY/query" \
  "POST" \
  '{"sql":"SELECT COUNT(*) as count FROM agents","options":{"sessionMode":"first-primary"}}' \
  "count"

echo ""
echo "2️⃣  Testing athena-llm..."
test_endpoint \
  "Health check" \
  "$BASE_URL_LLM/health" \
  "GET" \
  "" \
  "healthy"

test_endpoint \
  "LLM Completion" \
  "$BASE_URL_LLM/complete" \
  "POST" \
  '{"prompt":"What is 2+2? Reply with just the number.","metadata":{"taskType":"test"}}' \
  "content"

echo ""
echo "3️⃣  Testing athena-web..."
test_endpoint \
  "Health check" \
  "$BASE_URL_WEB/health" \
  "GET" \
  "" \
  "healthy"

echo ""
echo "4️⃣  Testing athena-jobs..."
test_endpoint \
  "Health check" \
  "$BASE_URL_JOBS/health" \
  "GET" \
  "" \
  "healthy"

echo ""
echo "5️⃣  Testing athena-agents..."
test_endpoint \
  "Health check" \
  "$BASE_URL_AGENTS/health" \
  "GET" \
  "" \
  "healthy"

echo ""
echo "6️⃣  Testing athena-core (API Gateway)..."
test_endpoint \
  "Health check" \
  "$BASE_URL_CORE/health" \
  "GET" \
  "" \
  "healthy"

test_endpoint \
  "List agents" \
  "$BASE_URL_CORE/api/v2/agents" \
  "GET" \
  "" \
  "agents"

test_endpoint \
  "List tasks" \
  "$BASE_URL_CORE/api/v2/tasks" \
  "GET" \
  "" \
  "tasks"

test_endpoint \
  "Create task" \
  "$BASE_URL_CORE/api/v2/tasks" \
  "POST" \
  '{"description":"Test task from verification script","priority":5,"department":"research"}' \
  "taskId"

echo ""
echo "============================================="
echo "Test Results: $PASSED passed, $FAILED failed"

if [ $FAILED -eq 0 ]; then
  echo "🎉 All tests passed! Deployment successful!"
  exit 0
else
  echo "⚠️  Some tests failed. Check service logs with: wrangler tail SERVICE_NAME"
  exit 1
fi
