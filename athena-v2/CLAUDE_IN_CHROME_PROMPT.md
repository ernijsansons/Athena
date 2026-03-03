# Claude in Chrome: Fix Athena V2 AI Gateway Integration

## Mission
Configure the Cloudflare AI Gateway to work with Athena V2's LLM service, enabling proper request routing, caching, and analytics for DeepSeek API calls.

## Current Situation

### What Works ✅
- All 6 Athena V2 services deployed successfully
- DeepSeek API key works (tested: `sk-e11b74a937d642e4a91d1a254b673433`)
- Direct API calls to DeepSeek successful
- Database, queues, and all infrastructure operational

### What's Broken ❌
- AI Gateway integration returns errors:
  - `/compat/chat/completions` → `400 Bad Format`
  - `/deepseek/chat/completions` → `401 Unauthorized`
  - `/deepseek-anthropic/chat/completions` → `401 Unauthorized`
- athena-llm service currently bypassing gateway (temporary fix)
- No caching, analytics, or fallback chain working

### AI Gateway Details
- **Account ID:** `d2897bdebfa128919bd89b265e6a712e`
- **Gateway Name:** `athena-gateway`
- **Gateway URL:** `https://gateway.ai.cloudflare.com/v1/d2897bdebfa128919bd89b265e6a712e/athena-gateway`
- **Provider Key Configured:** "DeepSeek Anthropic (default)" with API key ending in `***+++***a33`

## Your Tasks

### Step 1: Navigate to AI Gateway
1. Go to: https://dash.cloudflare.com/d2897bdebfa128919bd89b265e6a712e/ai/ai-gateway/gateways/athena-gateway
2. Take a screenshot of the current configuration
3. Document all existing settings (providers, endpoints, cache settings)

### Step 2: Review Provider Configuration
1. Click on the "DeepSeek Anthropic" provider key
2. Document:
   - The exact provider alias/identifier used in API paths
   - The endpoint URL format expected
   - Whether authorization is handled by the gateway or passed through
   - Any special headers required (`cf-aig-authorization`, `Authorization`, etc.)
3. Check if there's a "Test" or "Try it" section that shows example API calls
4. Take screenshots of all configuration screens

### Step 3: Fix Configuration Issues
Based on what you find, configure the gateway to support these use cases:

**Primary Goal:** Make this curl command work:
```bash
curl -X POST "https://gateway.ai.cloudflare.com/v1/d2897bdebfa128919bd89b265e6a712e/athena-gateway/[CORRECT_PATH]/chat/completions" \
  -H "Content-Type: application/json" \
  -H "[CORRECT_AUTH_HEADER]: Bearer sk-e11b74a937d642e4a91d1a254b673433" \
  -d '{
    "model": "deepseek-chat",
    "messages": [{"role": "user", "content": "What is 2+2?"}],
    "max_tokens": 100
  }'
```

**Required Configuration:**
- ✅ DeepSeek provider properly configured
- ✅ API key stored securely (already done)
- ✅ Correct endpoint path documented
- ✅ Correct authorization header format documented
- ⚠️ Universal `/compat/` endpoint working OR provider-specific path working
- ⚠️ Caching enabled with TTL support
- ⚠️ Analytics/logging enabled
- ⚠️ Fallback chain configured (DeepSeek → Kimi → MiniMax) if supported

### Step 4: Document the Solution
Create a file with:
1. **Correct API endpoint format** - exact URL pattern to use
2. **Required headers** - exact header names and values
3. **Request body format** - any special fields needed
4. **Provider alias** - the exact identifier to use in paths
5. **Example working curl command** - tested and confirmed
6. **Caching configuration** - how to enable TTL per request
7. **Metadata configuration** - how to pass analytics tags

### Step 5: Test the Configuration
Run these test commands and document results:

**Test 1: Basic completion**
```bash
curl -X POST "[YOUR_DOCUMENTED_ENDPOINT]" \
  -H "Content-Type: application/json" \
  -H "[YOUR_DOCUMENTED_AUTH_HEADER]" \
  -d '{"model": "deepseek-chat", "messages": [{"role": "user", "content": "Say hello"}], "max_tokens": 50}'
```

**Test 2: With caching**
```bash
curl -X POST "[YOUR_DOCUMENTED_ENDPOINT]" \
  -H "Content-Type: application/json" \
  -H "[YOUR_DOCUMENTED_AUTH_HEADER]" \
  -H "cf-aig-cache-ttl: 3600" \
  -d '{"model": "deepseek-chat", "messages": [{"role": "user", "content": "What is 2+2?"}], "max_tokens": 10}'
```

**Test 3: With metadata**
```bash
curl -X POST "[YOUR_DOCUMENTED_ENDPOINT]" \
  -H "Content-Type: application/json" \
  -H "[YOUR_DOCUMENTED_AUTH_HEADER]" \
  -H "cf-aig-metadata: {\"agentId\":\"test\",\"taskType\":\"verification\"}" \
  -d '{"model": "deepseek-chat", "messages": [{"role": "user", "content": "Test"}], "max_tokens": 10}'
```

### Step 6: Check Analytics
1. Navigate to the Analytics tab in the AI Gateway dashboard
2. Verify that test requests appear in the logs
3. Check cache hit rates
4. Take screenshot showing analytics working

### Step 7: Configure Fallback Providers (if supported)
If the AI Gateway supports fallback chains:
1. Add Kimi/Moonshot as secondary provider
2. Add MiniMax as tertiary provider
3. Configure automatic fallback on 5xx errors
4. Test fallback by simulating DeepSeek failure

## Expected Deliverables

Create a file: `C:\dev\Athena\athena-v2\AI_GATEWAY_SOLUTION.md` with:

```markdown
# AI Gateway Configuration - SOLUTION

## Working Configuration

### Endpoint Format
- **Base URL:** https://gateway.ai.cloudflare.com/v1/d2897bdebfa128919bd89b265e6a712e/athena-gateway
- **Provider Path:** [EXACT PATH YOU DISCOVERED]
- **Full Endpoint:** [COMPLETE URL]

### Headers Required
\`\`\`
Content-Type: application/json
[AUTH_HEADER_NAME]: Bearer [API_KEY]
cf-aig-cache-ttl: [OPTIONAL TTL IN SECONDS]
cf-aig-metadata: [OPTIONAL JSON STRING]
\`\`\`

### Request Body Format
\`\`\`json
{
  "model": "deepseek-chat",
  "messages": [{"role": "user", "content": "prompt"}],
  "max_tokens": 2000,
  "temperature": 0.7
}
\`\`\`

### Response Format
\`\`\`json
{
  "choices": [{"message": {"content": "response"}}],
  "usage": {"prompt_tokens": 10, "completion_tokens": 5}
}
\`\`\`

### Working Example
\`\`\`bash
curl -X POST "[EXACT URL]" \\
  -H "Content-Type: application/json" \\
  -H "[EXACT HEADER]" \\
  -d '[EXACT BODY]'
# Response: [PASTE ACTUAL RESPONSE]
\`\`\`

### Code Changes Needed

Update `athena-llm/src/index.ts`:

\`\`\`typescript
// Line ~113: Update endpoint construction
const gatewayUrl = \`https://gateway.ai.cloudflare.com/v1/\${env.AI_GATEWAY_ACCOUNT_ID}/\${env.AI_GATEWAY_NAME}\`;
const endpoint = \`\${gatewayUrl}/[YOUR_DISCOVERED_PATH]\`;

// Line ~129: Update headers
const headers: Record<string, string> = {
  'Content-Type': 'application/json',
  '[YOUR_DISCOVERED_HEADER]': \`Bearer \${apiKey}\`,
};
\`\`\`

## Caching Configuration

- **Cache TTL Header:** [NAME]
- **Format:** [FORMAT]
- **Example:** [EXAMPLE]
- **Verified Working:** ✅/❌

## Analytics Configuration

- **Metadata Header:** [NAME]
- **Format:** [FORMAT]
- **Example:** [EXAMPLE]
- **Dashboard URL:** https://dash.cloudflare.com/d2897bdebfa128919bd89b265e6a712e/ai/ai-gateway/gateways/athena-gateway/analytics
- **Verified Working:** ✅/❌

## Fallback Configuration

- **Supported:** ✅/❌
- **Configuration Method:** [DESCRIBE]
- **Fallback Order:** DeepSeek → Kimi → MiniMax
- **Tested:** ✅/❌

## Screenshots

[Include screenshots showing]:
1. AI Gateway provider configuration
2. Successful API test response
3. Analytics dashboard with logged requests
4. Cache hit metrics (if available)
```

## Troubleshooting Guide

### If you encounter "Bad Format" errors:
- Check if the request body matches OpenAI API format exactly
- Verify model name is supported: `deepseek-chat`
- Check for extra/missing fields in request body
- Look for gateway-specific fields in documentation

### If you encounter "Unauthorized" errors:
- Verify API key is correctly configured in gateway
- Check if authorization header should be passed through or handled by gateway
- Try both `Authorization` and `cf-aig-authorization` headers
- Check if provider alias in path is correct

### If provider path is unclear:
- Look for "Endpoint" or "API Path" in provider configuration
- Check for examples in Cloudflare AI Gateway documentation
- Try common patterns: `/compat/`, `/openai/`, `/[provider-name]/`
- Check if universal endpoint vs provider-specific endpoint

### If caching doesn't work:
- Verify cache headers are in correct format
- Check if caching needs to be enabled in gateway settings
- Look for cache configuration in provider settings
- Test with deterministic prompt (same input should cache)

## Success Criteria

You've succeeded when:
- ✅ curl command to AI Gateway returns valid DeepSeek response
- ✅ Second identical request shows cache hit (faster response)
- ✅ Request appears in AI Gateway analytics dashboard
- ✅ Metadata is visible in analytics logs
- ✅ All configuration details documented in AI_GATEWAY_SOLUTION.md
- ✅ Code changes needed are clearly specified

## Additional Resources

- **Cloudflare AI Gateway Docs:** https://developers.cloudflare.com/ai-gateway/
- **DeepSeek API Docs:** https://platform.deepseek.com/api-docs/
- **OpenAI API Format:** https://platform.openai.com/docs/api-reference/chat/create
- **Current athena-llm code:** C:\dev\Athena\athena-v2\athena-llm\src\index.ts

## Contact for Questions

If you encounter issues or need clarification:
1. Document the exact error message
2. Include screenshots of relevant configuration screens
3. Note any differences from expected behavior
4. Save all findings to AI_GATEWAY_SOLUTION.md even if incomplete

---

**Note:** This is critical infrastructure for Athena V2. Take your time, be thorough, and document everything you find. The goal is to enable proper LLM routing with caching and analytics, not just get it working minimally.
