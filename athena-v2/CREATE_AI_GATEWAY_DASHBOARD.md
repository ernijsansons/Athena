# Create AI Gateway via Cloudflare Dashboard

The API token doesn't have AI Gateway permissions, so we'll create it manually via the dashboard.

---

## Quick Steps (5 minutes)

### 1. Open Cloudflare Dashboard

Go to: https://dash.cloudflare.com/d2897bdebfa128919bd89b265e6a712e/ai/ai-gateway

Or navigate:
1. https://dash.cloudflare.com
2. Select your account
3. Click **"AI"** in the left sidebar
4. Click **"AI Gateway"**

### 2. Create New Gateway

1. Click the **"Create Gateway"** button
2. Enter Gateway name: **`athena-gateway`**
3. Click **"Create"**

That's it! The gateway will be created with default settings.

### 3. Copy Gateway Endpoint

After creation, you'll see the gateway endpoint:
```
https://gateway.ai.cloudflare.com/v1/d2897bdebfa128919bd89b265e6a712e/athena-gateway
```

The full endpoint for OpenAI-compatible APIs will be:
```
https://gateway.ai.cloudflare.com/v1/d2897bdebfa128919bd89b265e6a712e/athena-gateway/openai/v1/chat/completions
```

---

## Optional: Configure Gateway Settings

Once created, you can configure:

### Caching
- Enable caching for deterministic prompts
- Set TTL (Time To Live) for cached responses
- Default: **1 hour** is good for most use cases

### Rate Limiting
- Protect against runaway costs
- Set limits per time window
- Recommended: **1000 requests per minute**

### Logging
- Enable request/response logging
- Useful for debugging and analytics
- Recommended: **Enabled**

To configure these, click on your gateway name → **Settings**

---

## Test Gateway

After creation, test it works:

```bash
curl -X POST "https://gateway.ai.cloudflare.com/v1/d2897bdebfa128919bd89b265e6a712e/athena-gateway/openai/v1/chat/completions" \
  -H "Authorization: Bearer sk-e11b74a937d642e4a91d1a254b673433" \
  -H "Content-Type: application/json" \
  -d '{
    "model": "deepseek-chat",
    "messages": [{"role": "user", "content": "Say hello"}]
  }'
```

**Expected response:**
```json
{
  "choices": [
    {
      "message": {
        "content": "Hello!"
      }
    }
  ]
}
```

---

## Next Steps

Once the gateway is created and tested:

1. ✅ Confirm gateway works (run test command above)
2. Update `athena-llm/src/index.ts` to use gateway
3. Deploy updated athena-llm service
4. Test Athena end-to-end

Let me know when the gateway is created and I'll help with the next steps!

---

## Troubleshooting

### Can't find AI Gateway in dashboard
- Make sure you're in the correct account (d2897bdebfa128919bd89b265e6a712e)
- AI Gateway might be under **Workers & Pages** → **AI**

### Gateway created but test fails
- Wait 30 seconds for gateway to propagate
- Check that DeepSeek API key is correct
- Try adding the API key in gateway settings

### Error: "Unauthorized"
- The gateway might need API keys configured
- Go to gateway settings → Add Provider Keys → DeepSeek

---

**Status:** Ready to create via dashboard
**Dashboard URL:** https://dash.cloudflare.com/d2897bdebfa128919bd89b265e6a712e/ai/ai-gateway
