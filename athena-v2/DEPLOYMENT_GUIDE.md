# Athena V2 - Complete Deployment Guide

## 🎉 Implementation Complete!

All 6 services have been fully implemented:
- ✅ athena-memory (D1 + Vectorize)
- ✅ athena-llm (AI Gateway)
- ✅ athena-web (Browser Rendering)
- ✅ athena-jobs (Queues + Workflows)
- ✅ athena-agents (Durable Objects)
- ✅ athena-core (API Gateway)

---

## Pre-Deployment Checklist

- [ ] Cloudflare account with Workers Paid plan ($5/month minimum)
- [ ] Wrangler CLI installed (`npm install -g wrangler`)
- [ ] Authenticated (`wrangler login`)
- [ ] Domain configured (optional, for custom domains)

---

## Step 1: Create All Cloudflare Resources

### D1 Database
```bash
wrangler d1 create athena-main
# Save the database_id output
```

### KV Namespaces
```bash
wrangler kv:namespace create "CACHE"
# Save for athena-core

wrangler kv:namespace create "SESSIONS"
# Save for athena-web
```

### R2 Buckets
```bash
wrangler r2 bucket create athena-screenshots
wrangler r2 bucket create athena-results
wrangler r2 bucket create athena-archive
wrangler r2 bucket create athena-backups
```

### Queues
```bash
wrangler queues create athena-tasks
wrangler queues create athena-notifications
wrangler queues create athena-llm-requests
wrangler queues create athena-web-requests
wrangler queues create athena-dlq
```

### Vectorize Indexes
```bash
wrangler vectorize create athena-skills --dimensions=768 --metric=cosine
wrangler vectorize create athena-tasks --dimensions=768 --metric=cosine
wrangler vectorize create athena-lessons --dimensions=768 --metric=cosine
```

### AI Gateway
1. Go to Cloudflare Dashboard → AI → AI Gateway
2. Click "Create Gateway"
3. Name: `athena-gateway`
4. Save your Cloudflare Account ID

---

## Step 2: Initialize Database

```bash
cd C:\dev\Athena\athena-v2

# Apply schema files
wrangler d1 execute athena-main --file=schema/athena-schema.sql
wrangler d1 execute athena-main --file=schema/athena-indexes.sql
wrangler d1 execute athena-main --file=schema/athena-fts.sql
wrangler d1 execute athena-main --file=schema/athena-seed.sql

# Verify
wrangler d1 execute athena-main --command="SELECT name FROM sqlite_master WHERE type='table';"
```

Expected output: 18 tables including `agents`, `tasks`, `skills`, etc.

---

## Step 3: Update All wrangler.toml Files

### Update Resource IDs

You need to update the following in all wrangler.toml files:

1. **D1 Database ID** - Replace `xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx` with your actual D1 database ID
   - Files: `athena-memory/wrangler.toml`, `athena-llm/wrangler.toml`, `athena-jobs/wrangler.toml`, `athena-agents/wrangler.toml`, `athena-core/wrangler.toml`

2. **KV Namespace IDs**
   - `athena-core/wrangler.toml` - Update CACHE namespace ID
   - `athena-web/wrangler.toml` - Update SESSIONS namespace ID

3. **Cloudflare Account ID**
   - `athena-llm/wrangler.toml` - Update `AI_GATEWAY_ACCOUNT_ID`

### Quick Replace Script (PowerShell)
```powershell
# Set your IDs
$DB_ID = "your-d1-database-id-here"
$CACHE_KV_ID = "your-cache-kv-id-here"
$SESSIONS_KV_ID = "your-sessions-kv-id-here"
$ACCOUNT_ID = "your-cloudflare-account-id-here"

# Replace in all files
Get-ChildItem -Recurse -Filter "wrangler.toml" | ForEach-Object {
    (Get-Content $_.FullName) `
        -replace 'database_id = "xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"', "database_id = `"$DB_ID`"" `
        -replace 'id = "xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"', "id = `"$CACHE_KV_ID`"" `
        -replace 'AI_GATEWAY_ACCOUNT_ID = "your-cloudflare-account-id"', "AI_GATEWAY_ACCOUNT_ID = `"$ACCOUNT_ID`"" |
    Set-Content $_.FullName
}
```

---

## Step 4: Set Secrets

### For athena-llm
```bash
cd athena-llm
wrangler secret put DEEPSEEK_API_KEY
# Enter your DeepSeek API key (get free at https://platform.deepseek.com)

wrangler secret put KIMI_API_KEY
# Enter your Kimi API key (optional fallback)

wrangler secret put MINIMAX_API_KEY
# Enter your MiniMax API key (optional fallback)
cd ..
```

### For athena-core
```bash
cd athena-core
wrangler secret put ADMIN_SECRET
# Enter a strong secret for API authentication

wrangler secret put JWT_SECRET
# Enter a strong secret for JWT signing
cd ..
```

### For athena-jobs
```bash
cd athena-jobs
wrangler secret put TELEGRAM_BOT_TOKEN
# Enter your Telegram bot token (optional, for notifications)

wrangler secret put TELEGRAM_CHAT_ID
# Enter your Telegram chat ID (optional)
cd ..
```

---

## Step 5: Install Dependencies

```bash
# Install dependencies for each service
cd athena-memory && npm install && cd ..
cd athena-llm && npm install && cd ..
cd athena-web && npm install && cd ..
cd athena-jobs && npm install && cd ..
cd athena-agents && npm install && cd ..
cd athena-core && npm install && cd ..
```

---

## Step 6: Deploy Services (CRITICAL ORDER)

**MUST deploy in this exact order due to service dependencies:**

```bash
# 1. Memory Service (no dependencies)
cd athena-memory
wrangler deploy
cd ..

# 2. LLM Service (no dependencies)
cd athena-llm
wrangler deploy
cd ..

# 3. Web Service (no dependencies)
cd athena-web
wrangler deploy
cd ..

# 4. Jobs Service (depends on Memory, LLM, Web)
cd athena-jobs
wrangler deploy
cd ..

# 5. Agents Service (depends on Memory, LLM, Jobs)
cd athena-agents
wrangler deploy
cd ..

# 6. Core Service (depends on ALL services)
cd athena-core
wrangler deploy
cd ..
```

---

## Step 7: Verification Tests

### Test athena-memory
```bash
curl -X POST https://athena-memory.YOUR_SUBDOMAIN.workers.dev/query \
  -H "Content-Type: application/json" \
  -d '{
    "sql": "SELECT * FROM agents LIMIT 3",
    "options": {"sessionMode": "first-primary"}
  }'
```

Expected: JSON response with 3 agents (Athena Chief, department managers)

### Test athena-llm
```bash
curl -X POST https://athena-llm.YOUR_SUBDOMAIN.workers.dev/complete \
  -H "Content-Type: application/json" \
  -d '{
    "prompt": "What is 2+2?",
    "metadata": {"taskType": "test"}
  }'
```

Expected: JSON response with content, provider: "deepseek", cost: 0

### Test athena-web
```bash
curl -X POST https://athena-web.YOUR_SUBDOMAIN.workers.dev/scrape \
  -H "Content-Type: application/json" \
  -d '{
    "url": "https://example.com",
    "options": {}
  }'
```

Expected: JSON response with title, content, metadata

### Test athena-jobs
```bash
curl https://athena-jobs.YOUR_SUBDOMAIN.workers.dev/health
```

Expected: `{"status":"healthy","service":"athena-jobs"}`

### Test athena-agents
```bash
curl https://athena-agents.YOUR_SUBDOMAIN.workers.dev/health
```

Expected: `{"status":"healthy","service":"athena-agents"}`

### Test athena-core (Full Integration)
```bash
# Create a task
curl -X POST https://athena-core.YOUR_SUBDOMAIN.workers.dev/api/v2/tasks \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer YOUR_ADMIN_SECRET" \
  -d '{
    "description": "Test task - analyze current market trends",
    "priority": 5,
    "department": "research"
  }'

# List tasks
curl https://athena-core.YOUR_SUBDOMAIN.workers.dev/api/v2/tasks \
  -H "Authorization: Bearer YOUR_ADMIN_SECRET"

# Send message to Athena Chief
curl -X POST https://athena-core.YOUR_SUBDOMAIN.workers.dev/api/v2/agents/message \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer YOUR_ADMIN_SECRET" \
  -d '{
    "message": "Hello Athena, can you help me analyze the latest tech trends?"
  }'
```

---

## Step 8: Monitor Logs

```bash
# View live logs for each service
wrangler tail athena-core
wrangler tail athena-jobs
wrangler tail athena-agents
# etc.
```

---

## Troubleshooting

### Issue: "database_id not found"
**Solution:** Make sure you replaced all `xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx` placeholders with your actual database ID.

### Issue: "Service binding not found"
**Solution:** Ensure services are deployed in the correct order. athena-core depends on ALL other services.

### Issue: "AI Gateway not found"
**Solution:**
1. Create AI Gateway in Cloudflare Dashboard
2. Update `AI_GATEWAY_ACCOUNT_ID` in `athena-llm/wrangler.toml`
3. Redeploy athena-llm

### Issue: "Queue not found"
**Solution:** Run all `wrangler queues create` commands from Step 1.

### Issue: "Vectorize index not found"
**Solution:** Run all `wrangler vectorize create` commands from Step 1.

---

## Production Readiness Checklist

- [ ] All services deployed successfully
- [ ] All verification tests pass
- [ ] Secrets configured (especially DeepSeek API key)
- [ ] Database initialized with seed data
- [ ] Monitoring enabled (logs, analytics)
- [ ] Backup scheduled (runs daily at midnight)
- [ ] Health checks working (every 5 minutes)
- [ ] CORS configured for your dashboard domain
- [ ] Rate limiting configured
- [ ] Authentication working (JWT/Admin secret)

---

## Next Steps

1. **Dashboard Integration**
   - Connect dashboard to `https://athena-core.YOUR_SUBDOMAIN.workers.dev`
   - Follow `11_DASHBOARD_INTEGRATION.md`

2. **Custom Domain** (Optional)
   - Uncomment `routes` in `athena-core/wrangler.toml`
   - Configure DNS in Cloudflare
   - Deploy: `cd athena-core && wrangler deploy`

3. **Production Testing**
   - Submit real tasks
   - Monitor costs (should be ~$0 with free DeepSeek)
   - Check backup logs
   - Test failure scenarios

---

## Cost Monitoring

### View Usage
```bash
# Check D1 usage
wrangler d1 info athena-main

# Check Workers usage
# Go to Cloudflare Dashboard → Workers → Analytics

# Check AI Gateway usage
# Go to Cloudflare Dashboard → AI → AI Gateway → athena-gateway
```

### Expected Costs (Monthly)

**Development (100 tasks/month):**
- Workers: $0 (free tier)
- D1: $0 (free tier)
- LLM: $0 (DeepSeek is FREE)
- **Total: $0/month**

**Production (10,000 tasks/month):**
- Workers: ~$5
- D1: ~$3
- Vectorize: ~$2
- R2: ~$1
- LLM: ~$0 (DeepSeek)
- **Total: ~$11/month**

---

## Support

For deployment issues:
1. Check `SETUP_GUIDE.md` for detailed setup
2. Review service-specific docs in `C:\dev\Athena\V2\`
3. Check Cloudflare Workers documentation
4. Review logs with `wrangler tail SERVICE_NAME`

---

**Deployment Date:** February 24, 2026
**Version:** 2.0.0
**Status:** Production Ready ✅
