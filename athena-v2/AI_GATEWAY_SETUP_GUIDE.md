# AI Gateway Setup Guide

This guide walks you through configuring Cloudflare AI Gateway for Athena using the Cloudflare API.

---

## Prerequisites

- Cloudflare account (already logged in via wrangler)
- Account ID: `d2897bdebfa128919bd89b265e6a712e`
- DeepSeek API Key: `sk-e11b74a937d642e4a91d1a254b673433`

---

## Step 1: Create Cloudflare API Token

You need an API token with AI Gateway permissions to configure the gateway.

### Option A: Via Dashboard (Recommended)

1. Go to: https://dash.cloudflare.com/profile/api-tokens
2. Click **"Create Token"**
3. Use the **"Edit Cloudflare Workers"** template, OR create a custom token with:
   - **Account** → **AI Gateway** → **Edit**
   - **Account** → **Account Settings** → **Read**
4. Click **"Continue to summary"**
5. Click **"Create Token"**
6. **Copy the token** (you'll only see it once!)

### Option B: Quick Custom Token

Visit this URL to create a token with the right permissions:
```
https://dash.cloudflare.com/profile/api-tokens/create?template=edit-workers
```

---

## Step 2: Set Environment Variable

Once you have your API token, set it as an environment variable:

### Windows PowerShell:
```powershell
$env:CLOUDFLARE_API_TOKEN = "YOUR_TOKEN_HERE"
```

### Windows CMD:
```cmd
set CLOUDFLARE_API_TOKEN=YOUR_TOKEN_HERE
```

### Linux/macOS/Git Bash:
```bash
export CLOUDFLARE_API_TOKEN="YOUR_TOKEN_HERE"
```

---

## Step 3: Run Configuration Script

Choose one of the following methods:

### Method 1: PowerShell Script (Windows)
```powershell
cd C:\dev\Athena\athena-v2
.\configure-ai-gateway.ps1
```

### Method 2: Bash Script (Linux/macOS/Git Bash)
```bash
cd /c/dev/Athena/athena-v2
chmod +x configure-ai-gateway.sh
./configure-ai-gateway.sh
```

### Method 3: Manual curl Commands

If scripts don't work, run these commands manually:

#### Check if gateway exists:
```bash
curl -X GET \
  "https://api.cloudflare.com/client/v4/accounts/d2897bdebfa128919bd89b265e6a712e/ai-gateway/gateways" \
  -H "Authorization: Bearer $CLOUDFLARE_API_TOKEN" \
  -H "Content-Type: application/json"
```

#### Create gateway (if it doesn't exist):
```bash
curl -X POST \
  "https://api.cloudflare.com/client/v4/accounts/d2897bdebfa128919bd89b265e6a712e/ai-gateway/gateways" \
  -H "Authorization: Bearer $CLOUDFLARE_API_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "id": "athena-gateway",
    "cache_invalidate_on_update": true,
    "cache_ttl": 3600,
    "collect_logs": true,
    "rate_limiting_interval": 60,
    "rate_limiting_limit": 1000,
    "rate_limiting_technique": "sliding"
  }'
```

#### Test gateway:
```bash
curl -X POST \
  "https://gateway.ai.cloudflare.com/v1/d2897bdebfa128919bd89b265e6a712e/athena-gateway/openai/v1/chat/completions" \
  -H "Authorization: Bearer sk-e11b74a937d642e4a91d1a254b673433" \
  -H "Content-Type: application/json" \
  -d '{
    "model": "deepseek-chat",
    "messages": [{"role": "user", "content": "Say hello"}]
  }'
```

---

## Step 4: Verify Gateway Configuration

After running the script, verify the gateway is working:

1. **Via Dashboard:**
   - Go to: https://dash.cloudflare.com/d2897bdebfa128919bd89b265e6a712e/ai/ai-gateway/athena-gateway
   - You should see the gateway with configuration details

2. **Via API Test:**
   - The script will automatically test the gateway
   - You should see a response from DeepSeek

---

## Step 5: Update athena-llm Service

Once the gateway is configured and tested, update the athena-llm service to use it.

### Edit `athena-llm/src/index.ts`:

Replace lines 123-125 (the temporary direct API call) with:

```typescript
// Use AI Gateway endpoint
const gatewayEndpoint = `https://gateway.ai.cloudflare.com/v1/${env.AI_GATEWAY_ACCOUNT_ID}/${env.AI_GATEWAY_NAME}/openai/v1/chat/completions`;
const endpoint = gatewayEndpoint;
```

Or, more specifically, replace this section:

```typescript
// TEMPORARY: Call provider directly until AI Gateway is properly configured
// TODO: Re-enable AI Gateway once format issues are resolved
const endpoint = getProviderDirectEndpoint(provider);
```

With:

```typescript
// Use AI Gateway for all requests
const endpoint = `https://gateway.ai.cloudflare.com/v1/${env.AI_GATEWAY_ACCOUNT_ID}/${env.AI_GATEWAY_NAME}/openai/v1/chat/completions`;
```

### Deploy the updated service:

```bash
cd C:\dev\Athena\athena-v2\athena-llm
npx wrangler deploy
```

---

## Step 6: Test End-to-End

After deploying, test that Athena works with the AI Gateway:

```bash
curl -X POST https://athena-core.ernijs-ansons.workers.dev/api/v2/agents/message \
  -H "Authorization: Bearer VL9AFehVeHZoqpbvzHx/YDKgnnwrUE+kRaRN9iLqIKw=" \
  -H "Content-Type: application/json" \
  -d '{"message": "Athena, say hello and confirm you are using AI Gateway"}'
```

Check the Telegram notification and verify the response.

---

## Troubleshooting

### Error: "Unauthorized" (Code 2009)
- **Cause:** API token is missing or invalid
- **Solution:** Re-create API token with correct permissions (see Step 1)

### Error: "Gateway not found"
- **Cause:** Gateway wasn't created successfully
- **Solution:** Check dashboard at https://dash.cloudflare.com/d2897bdebfa128919bd89b265e6a712e/ai/ai-gateway/
- Manually create gateway if needed

### Error: "Invalid request format"
- **Cause:** Request body doesn't match expected format
- **Solution:** Ensure using OpenAI-compatible format with DeepSeek

### Gateway test fails but creation succeeded
- **Cause:** DeepSeek API key might need to be configured in gateway settings
- **Solution:** Go to gateway dashboard and add DeepSeek provider credentials

---

## Benefits Once Configured

✅ **Caching:** Repeated prompts are cached (saves cost & improves latency)
✅ **Analytics:** Centralized dashboard for all LLM usage
✅ **Fallback:** Automatic provider switching (DeepSeek → Kimi → MiniMax)
✅ **Rate Limiting:** Protection against runaway costs
✅ **Logging:** Request/response logging for debugging

---

## Configuration Summary

| Setting | Value |
|---------|-------|
| Account ID | `d2897bdebfa128919bd89b265e6a712e` |
| Gateway Name | `athena-gateway` |
| Gateway Endpoint | `https://gateway.ai.cloudflare.com/v1/d2897bdebfa128919bd89b265e6a712e/athena-gateway/openai/v1/chat/completions` |
| Dashboard URL | https://dash.cloudflare.com/d2897bdebfa128919bd89b265e6a712e/ai/ai-gateway/athena-gateway |
| Cache TTL | 3600 seconds (1 hour) |
| Rate Limit | 1000 requests per minute |

---

## References

- [Cloudflare AI Gateway Overview](https://developers.cloudflare.com/ai-gateway/)
- [Getting Started Guide](https://developers.cloudflare.com/ai-gateway/get-started/)
- [Manage Gateways](https://developers.cloudflare.com/ai-gateway/configuration/manage-gateway/)
- [AI Gateway API Create](https://developers.cloudflare.com/api/resources/ai_gateway/methods/create/)

---

**Status:** Ready to configure - follow steps above
**Last Updated:** 2026-02-25
