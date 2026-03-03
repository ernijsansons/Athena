# Athena V2 Setup Guide

## Implementation Status

### ✅ Completed
- [x] Directory structure
- [x] Package.json and tsconfig.json for all services
- [x] Database schema files (athena-schema.sql, athena-indexes.sql, athena-fts.sql, athena-seed.sql)
- [x] athena-memory service (D1 Sessions + Vectorize)
- [x] athena-llm service (AI Gateway wrapper)

### ⏳ Remaining
- [ ] athena-web service (Browser Rendering)
- [ ] athena-jobs service (Queues + Workflows)
- [ ] athena-agents service (Durable Objects with Agents SDK)
- [ ] athena-core service (API Gateway)

---

## Prerequisites

1. Cloudflare account with Workers paid plan
2. Wrangler CLI installed: `npm install -g wrangler`
3. Authenticated: `wrangler login`

---

## Step 1: Create Cloudflare Resources

### D1 Databases

```bash
# Create main database
wrangler d1 create athena-main

# Save the database_id output, you'll need it for wrangler.toml files
# Example output: database_id = "xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"

# Create staging database
wrangler d1 create athena-staging
```

### KV Namespaces

```bash
# For athena-core (caching)
wrangler kv:namespace create "CACHE"
# Save the id output

# For athena-web (session management)
wrangler kv:namespace create "SESSIONS"
# Save the id output
```

### R2 Buckets

```bash
# For screenshots
wrangler r2 bucket create athena-screenshots

# For results
wrangler r2 bucket create athena-results

# For archives
wrangler r2 bucket create athena-archive

# For backups
wrangler r2 bucket create athena-backups
```

### Queues

```bash
# Create all queues
wrangler queues create athena-tasks
wrangler queues create athena-notifications
wrangler queues create athena-llm-requests
wrangler queues create athena-web-requests
wrangler queues create athena-dlq
```

### Vectorize Indexes

```bash
# Create vector indexes for semantic search
wrangler vectorize create athena-skills --dimensions=768 --metric=cosine
wrangler vectorize create athena-tasks --dimensions=768 --metric=cosine
wrangler vectorize create athena-lessons --dimensions=768 --metric=cosine
```

### AI Gateway

1. Go to Cloudflare Dashboard → AI → AI Gateway
2. Click "Create Gateway"
3. Name: `athena-gateway`
4. Save your Account ID

---

## Step 2: Initialize Database

```bash
# Navigate to project root
cd C:\dev\Athena\athena-v2

# Apply schema
wrangler d1 execute athena-main --file=schema/athena-schema.sql

# Apply indexes
wrangler d1 execute athena-main --file=schema/athena-indexes.sql

# Apply FTS
wrangler d1 execute athena-main --file=schema/athena-fts.sql

# Apply seed data
wrangler d1 execute athena-main --file=schema/athena-seed.sql

# Verify tables created
wrangler d1 execute athena-main --command="SELECT name FROM sqlite_master WHERE type='table';"
```

---

## Step 3: Update wrangler.toml Files

Replace placeholder IDs in all wrangler.toml files:

1. **athena-memory/wrangler.toml**
   - Replace `database_id` with your actual D1 database ID

2. **athena-llm/wrangler.toml**
   - Replace `database_id` with your actual D1 database ID
   - Replace `AI_GATEWAY_ACCOUNT_ID` with your Cloudflare Account ID

3. **athena-web/wrangler.toml**
   - Replace KV namespace ID

4. **athena-jobs/wrangler.toml**
   - Replace `database_id` with your actual D1 database ID

5. **athena-agents/wrangler.toml**
   - No database binding needed yet (uses service bindings)

6. **athena-core/wrangler.toml**
   - Replace `database_id` with your actual D1 database ID
   - Replace KV namespace ID for CACHE

---

## Step 4: Set Secrets

### For athena-core
```bash
cd athena-core
wrangler secret put ADMIN_SECRET
wrangler secret put JWT_SECRET
wrangler secret put TELEGRAM_BOT_TOKEN
cd ..
```

### For athena-llm
```bash
cd athena-llm
wrangler secret put DEEPSEEK_API_KEY
wrangler secret put KIMI_API_KEY
wrangler secret put MINIMAX_API_KEY
cd ..
```

### For athena-jobs
```bash
cd athena-jobs
wrangler secret put TELEGRAM_BOT_TOKEN
wrangler secret put TELEGRAM_CHAT_ID
cd ..
```

---

## Step 5: Install Dependencies

```bash
# Install dependencies for each service
for dir in athena-core athena-llm athena-web athena-memory athena-jobs athena-agents; do
  cd $dir
  npm install
  cd ..
done
```

---

## Step 6: Deploy Services (In Order)

**IMPORTANT:** Services must be deployed in dependency order:

```bash
# 1. Memory service (no dependencies)
cd athena-memory
wrangler deploy
cd ..

# 2. LLM service (no dependencies)
cd athena-llm
wrangler deploy
cd ..

# 3. Web service (no dependencies) - TO BE IMPLEMENTED
cd athena-web
wrangler deploy
cd ..

# 4. Jobs service (depends on memory, llm, web) - TO BE IMPLEMENTED
cd athena-jobs
wrangler deploy
cd ..

# 5. Agents service (depends on all above) - TO BE IMPLEMENTED
cd athena-agents
wrangler deploy
cd ..

# 6. Core service (depends on all) - TO BE IMPLEMENTED
cd athena-core
wrangler deploy
cd ..
```

---

## Step 7: Verify Deployment

### Test athena-memory service
```bash
curl -X POST https://athena-memory.YOUR_SUBDOMAIN.workers.dev/query \
  -H "Content-Type: application/json" \
  -d '{
    "sql": "SELECT * FROM agents LIMIT 5",
    "options": {"sessionMode": "first-primary"}
  }'
```

### Test athena-llm service
```bash
curl -X POST https://athena-llm.YOUR_SUBDOMAIN.workers.dev/complete \
  -H "Content-Type: application/json" \
  -d '{
    "prompt": "Hello, who are you?",
    "metadata": {"taskType": "test"}
  }'
```

---

## Step 8: Monitor Services

```bash
# View live logs for a service
wrangler tail athena-memory
wrangler tail athena-llm

# View analytics in Cloudflare Dashboard
# Workers → Analytics
# AI Gateway → Usage
```

---

## Common Issues & Solutions

### Issue: "database_id not found"
**Solution:** Make sure you replaced the placeholder `xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx` with your actual database ID from Step 1.

### Issue: "Secret not found"
**Solution:** Run the `wrangler secret put` commands from Step 4 in the correct service directory.

### Issue: "Service binding not found"
**Solution:** Deploy dependencies first. For example, athena-core requires all other services to be deployed first.

### Issue: "AI Gateway not found"
**Solution:** Create the AI Gateway in the Cloudflare Dashboard and update `AI_GATEWAY_ACCOUNT_ID` in athena-llm/wrangler.toml.

---

## Resource IDs Reference

Create a file to store your resource IDs:

```bash
# Create resource-ids.txt
cat > resource-ids.txt << EOF
D1_DATABASE_ID=xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx
KV_CACHE_ID=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa
KV_SESSIONS_ID=bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb
CLOUDFLARE_ACCOUNT_ID=cccccccccccccccccccccccccccccccc
EOF
```

---

## Next Steps

1. **Implement remaining services:**
   - Use the implementation checklist in `12_IMPLEMENTATION_CHECKLIST.md`
   - Follow the code examples in that document
   - Reference the service-specific docs:
     - `06_BROWSER_RENDERING.md` for athena-web
     - `05_WORKFLOWS.md` for athena-jobs
     - `04_AGENTS_SDK.md` for athena-agents
     - `03_SERVICE_BINDINGS.md` for athena-core

2. **Test integration:**
   - Deploy services in order
   - Test service bindings
   - Verify data flows correctly

3. **Dashboard integration:**
   - Follow `11_DASHBOARD_INTEGRATION.md`
   - Connect to athena-core API
   - Test real-time updates

---

## Cost Estimation

### Development (100 tasks/month)
- D1: Free tier
- Workers: Free tier
- AI Gateway: Free (DeepSeek)
- **Total: ~$0/month**

### Production (10,000 tasks/month)
- D1: ~$3/month
- Workers: ~$5/month
- AI Gateway: ~$0 (DeepSeek)
- Vectorize: ~$2/month
- R2: ~$1/month
- **Total: ~$11/month**

---

## Support

For questions:
1. Check the documentation in `C:\dev\Athena\V2\`
2. Review `CLAUDE.md` for project conventions
3. Check implementation examples in `12_IMPLEMENTATION_CHECKLIST.md`
