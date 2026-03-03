#!/bin/bash
# Cloudflare AI Gateway Configuration Script
# This script creates and configures the AI Gateway for Athena

set -e

# Configuration
ACCOUNT_ID="${CLOUDFLARE_ACCOUNT_ID:-d2897bdebfa128919bd89b265e6a712e}"
GATEWAY_NAME="${GATEWAY_NAME:-athena-gateway}"
API_TOKEN="${CLOUDFLARE_API_TOKEN}"

# Colors
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
CYAN='\033[0;36m'
NC='\033[0m' # No Color

echo -e "${CYAN}=================================="
echo -e "Cloudflare AI Gateway Setup"
echo -e "==================================${NC}"
echo ""

# Check for API token
if [ -z "$API_TOKEN" ]; then
    echo -e "${YELLOW}No API token found.${NC}"
    echo ""
    echo -e "${CYAN}To create an API token:${NC}"
    echo "1. Go to: https://dash.cloudflare.com/profile/api-tokens"
    echo "2. Click 'Create Token'"
    echo "3. Use 'Edit Cloudflare Workers' template or create custom with:"
    echo "   - Account | AI Gateway | Edit"
    echo "   - Account | Account Settings | Read"
    echo "4. Set the token as an environment variable:"
    echo "   export CLOUDFLARE_API_TOKEN='YOUR_TOKEN_HERE'"
    echo "5. Run this script again"
    echo ""
    exit 1
fi

echo -e "${CYAN}Using Account ID: $ACCOUNT_ID${NC}"
echo -e "${CYAN}Gateway Name: $GATEWAY_NAME${NC}"
echo ""

# Step 1: Check if gateway exists
echo -e "${CYAN}Step 1: Checking if gateway exists...${NC}"
RESPONSE=$(curl -s -X GET \
    "https://api.cloudflare.com/client/v4/accounts/$ACCOUNT_ID/ai-gateway/gateways" \
    -H "Authorization: Bearer $API_TOKEN" \
    -H "Content-Type: application/json")

SUCCESS=$(echo "$RESPONSE" | grep -o '"success":[^,]*' | cut -d':' -f2)

if [ "$SUCCESS" = "true" ]; then
    GATEWAY_EXISTS=$(echo "$RESPONSE" | grep -o "\"id\":\"$GATEWAY_NAME\"" || echo "")

    if [ -n "$GATEWAY_EXISTS" ]; then
        echo -e "${GREEN}✓ Gateway '$GATEWAY_NAME' already exists!${NC}"
        echo ""
    else
        echo -e "${YELLOW}Gateway does not exist. Creating it now...${NC}"

        # Step 2: Create gateway
        CREATE_RESPONSE=$(curl -s -X POST \
            "https://api.cloudflare.com/client/v4/accounts/$ACCOUNT_ID/ai-gateway/gateways" \
            -H "Authorization: Bearer $API_TOKEN" \
            -H "Content-Type: application/json" \
            -d "{
                \"id\": \"$GATEWAY_NAME\",
                \"cache_invalidate_on_update\": true,
                \"cache_ttl\": 3600,
                \"collect_logs\": true,
                \"rate_limiting_interval\": 60,
                \"rate_limiting_limit\": 1000,
                \"rate_limiting_technique\": \"sliding\"
            }")

        CREATE_SUCCESS=$(echo "$CREATE_RESPONSE" | grep -o '"success":[^,]*' | cut -d':' -f2)

        if [ "$CREATE_SUCCESS" = "true" ]; then
            echo -e "${GREEN}✓ Gateway created successfully!${NC}"
            echo ""
        else
            echo -e "${RED}✗ Failed to create gateway:${NC}"
            echo "$CREATE_RESPONSE" | python3 -m json.tool 2>/dev/null || echo "$CREATE_RESPONSE"
            exit 1
        fi
    fi
else
    echo -e "${RED}✗ Failed to list gateways:${NC}"
    echo "$RESPONSE" | python3 -m json.tool 2>/dev/null || echo "$RESPONSE"
    exit 1
fi

# Step 3: Test gateway endpoint
echo -e "${CYAN}Step 2: Testing gateway endpoint...${NC}"
GATEWAY_ENDPOINT="https://gateway.ai.cloudflare.com/v1/$ACCOUNT_ID/$GATEWAY_NAME/openai/v1/chat/completions"
echo -e "${CYAN}Endpoint: $GATEWAY_ENDPOINT${NC}"

TEST_RESPONSE=$(curl -s -X POST "$GATEWAY_ENDPOINT" \
    -H "Authorization: Bearer sk-e11b74a937d642e4a91d1a254b673433" \
    -H "Content-Type: application/json" \
    -d '{
        "model": "deepseek-chat",
        "messages": [{"role": "user", "content": "Say hello"}]
    }')

if echo "$TEST_RESPONSE" | grep -q "choices"; then
    echo -e "${GREEN}✓ Gateway is working!${NC}"
    CONTENT=$(echo "$TEST_RESPONSE" | grep -o '"content":"[^"]*"' | head -1 | cut -d'"' -f4)
    echo -e "${GREEN}Response: $CONTENT${NC}"
    echo ""
else
    echo -e "${RED}✗ Gateway test failed:${NC}"
    echo "$TEST_RESPONSE" | python3 -m json.tool 2>/dev/null || echo "$TEST_RESPONSE"
    echo ""
    echo -e "${YELLOW}Check the dashboard:${NC}"
    echo "https://dash.cloudflare.com/$ACCOUNT_ID/ai/ai-gateway/$GATEWAY_NAME"
    echo ""
fi

# Step 4: Display configuration summary
echo -e "${CYAN}=================================="
echo -e "Configuration Summary"
echo -e "==================================${NC}"
echo ""
echo -e "${CYAN}Gateway Endpoint:${NC}"
echo "  $GATEWAY_ENDPOINT"
echo ""
echo -e "${CYAN}Environment Variables for athena-llm:${NC}"
echo "  AI_GATEWAY_ACCOUNT_ID = \"$ACCOUNT_ID\""
echo "  AI_GATEWAY_NAME = \"$GATEWAY_NAME\""
echo ""
echo -e "${CYAN}Dashboard URL:${NC}"
echo "  https://dash.cloudflare.com/$ACCOUNT_ID/ai/ai-gateway/$GATEWAY_NAME"
echo ""
echo -e "${GREEN}✓ AI Gateway configuration complete!${NC}"
echo ""
echo -e "${CYAN}Next steps:${NC}"
echo "1. Update athena-llm/src/index.ts to use the gateway endpoint"
echo "2. Deploy athena-llm: cd athena-llm && npx wrangler deploy"
echo "3. Test with a real request through athena-core"
echo ""
