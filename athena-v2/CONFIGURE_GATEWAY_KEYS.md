# Configure AI Gateway Provider Keys

You have the gateway created! Now we need to add the DeepSeek API key.

---

## Quick Dashboard Setup (1 minute)

You should already have the modal open in your screenshot. Follow these steps:

### Option 1: Use BYOK (Stored Keys) - Recommended

1. In the modal "Choose how to authenticate with AI providers":
   - Click **"BYOK (Stored Keys)"**
   - Click the **"Learn more"** or **"Continue"** button

2. Go to the **"Provider Keys"** tab (top of the page)

3. Click **"Add Provider Key"** or **"Store Keys"**

4. Add DeepSeek credentials:
   - **Provider:** Select "OpenAI Compatible" or "Custom"
   - **Provider Name:** `deepseek` or `DeepSeek`
   - **API Key:** `sk-e11b74a937d642e4a91d1a254b673433`
   - **Base URL:** `https://api.deepseek.com/v1` (if asked)

5. Click **"Save"**

### Option 2: Use Unified Billing (Simpler but costs money)

1. Click **"Unified Billing"** in the modal
2. This uses Cloudflare's billing instead of your DeepSeek key
3. No API key needed, but you pay Cloudflare's rates

---

## After Configuration

Once you've added the key, test the gateway:

```bash
curl -X POST "https://gateway.ai.cloudflare.com/v1/d2897bdebfa128919bd89b265e6a712e/athena-gateway/openai/v1/chat/completions" \
  -H "Content-Type: application/json" \
  -d '{
    "model": "deepseek-chat",
    "messages": [{"role": "user", "content": "Say hello"}]
  }'
```

**Note:** With BYOK, you might NOT need the Authorization header in the request, as the key is stored in the gateway.

---

## Alternative: Use Gateway Without Stored Keys

If you don't want to store keys, you can pass the API key in each request:

```bash
curl -X POST "https://gateway.ai.cloudflare.com/v1/d2897bdebfa128919bd89b265e6a712e/athena-gateway/openai/v1/chat/completions" \
  -H "Authorization: Bearer sk-e11b74a937d642e4a91d1a254b673433" \
  -H "Content-Type: application/json" \
  -d '{
    "model": "deepseek-chat",
    "messages": [{"role": "user", "content": "Say hello"}]
  }'
```

This should work once the gateway is properly configured.

---

## Next Steps

Once you've configured the keys and the test works:

1. ✅ Gateway is ready
2. I'll update `athena-llm/src/index.ts` to use the gateway
3. Deploy the updated service
4. Test Athena end-to-end

**Let me know which option you chose and if the test works!**
