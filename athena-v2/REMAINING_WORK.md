# Remaining Implementation Work

## Summary

The foundation of Athena V2 has been implemented with:
- ✅ Complete directory structure
- ✅ All configuration files (package.json, tsconfig.json)
- ✅ Complete database schema (schema/, indexes, FTS, seed data)
- ✅ athena-memory service (D1 Sessions + Vectorize)
- ✅ athena-llm service (AI Gateway with fallback)
- ✅ Comprehensive setup guide with CLI commands

## Services Still To Implement

### 1. athena-web (Browser Rendering)
**Documentation:** `C:\dev\Athena\V2\06_BROWSER_RENDERING.md`

**Key Features:**
- Puppeteer integration via @cloudflare/puppeteer
- Web scraping with robots.txt compliance
- Screenshot capture to R2
- Search via DuckDuckGo
- PDF generation

**Implementation Reference:**
See `12_IMPLEMENTATION_CHECKLIST.md` Day 51-55 (lines 1806-2050)

**Wrangler.toml Location:**
`C:\dev\Athena\athena-v2\athena-web\wrangler.toml`

**Required Bindings:**
- BROWSER (Browser Rendering)
- SCREENSHOTS (R2 bucket)
- SESSIONS (KV namespace)

**Estimated Time:** 4-6 hours

---

### 2. athena-jobs (Queues + Workflows)
**Documentation:**
- `C:\dev\Athena\V2\05_WORKFLOWS.md`
- `C:\dev\Athena\V2\07_QUEUES_DLQ.md`

**Key Features:**
- Queue consumers (task, notification, LLM, web, DLQ)
- Durable Workflows:
  - ResearchWorkflow
  - TradingWorkflow
  - DeploymentWorkflow
  - TriageWorkflow
- Scheduled backup handler

**Implementation Reference:**
- Queue Consumers: `12_IMPLEMENTATION_CHECKLIST.md` Day 56-60 (lines 2056-2210)
- Workflows: Day 36-45 (lines 1547-1785)

**Wrangler.toml Location:**
`C:\dev\Athena\athena-v2\athena-jobs\wrangler.toml`

**Required Bindings:**
- All queues (producers and consumers)
- All workflow bindings
- Service bindings to LLM, Memory, Web
- R2 buckets (RESULTS, ARCHIVE, BACKUPS)

**Estimated Time:** 8-12 hours

---

### 3. athena-agents (Durable Objects with Agents SDK)
**Documentation:** `C:\dev\Athena\V2\04_AGENTS_SDK.md`

**Key Features:**
- AthenaChief (master agent)
  - Tool definitions
  - HITL approval gates
  - Scheduled tasks (daily briefing, health checks)
- Department agents (Engineering, Trading, Research)
- Worker agents

**Implementation Reference:**
- AthenaChief: `12_IMPLEMENTATION_CHECKLIST.md` Day 21-25 (lines 1052-1441)
- Department agents: Day 26-30 (lines 1445-1528)

**Wrangler.toml Location:**
`C:\dev\Athena\athena-v2\athena-agents\wrangler.toml`

**Required Bindings:**
- Durable Object bindings (5 DOs)
- Service bindings to LLM, Memory, Jobs
- NOTIFICATION_QUEUE (producer)
- SQLite migrations

**Estimated Time:** 10-15 hours

---

### 4. athena-core (API Gateway)
**Documentation:** `C:\dev\Athena\V2\03_SERVICE_BINDINGS.md`

**Key Features:**
- API routes:
  - `/api/v2/tasks` - Task management
  - `/api/v2/agents` - Agent management
  - `/api/v2/llm` - LLM proxy
  - `/api/v2/web` - Web proxy
  - `/api/v2/memory` - Memory proxy
- Auth middleware
- CORS handling
- Service binding orchestration

**Implementation Reference:**
`12_IMPLEMENTATION_CHECKLIST.md` Day 11-14 (lines 634-913)

**Wrangler.toml Location:**
`C:\dev\Athena\athena-v2\athena-core\wrangler.toml`

**Required Bindings:**
- Service bindings to ALL other services
- D1 database
- KV namespace (CACHE)

**Estimated Time:** 6-8 hours

---

## Implementation Order (Critical)

Services MUST be deployed in this order due to dependencies:

```
1. athena-memory ✅ (already deployed)
2. athena-llm ✅ (already deployed)
3. athena-web ⏳ (next)
4. athena-jobs ⏳ (depends on 1,2,3)
5. athena-agents ⏳ (depends on 1,2,4)
6. athena-core ⏳ (depends on ALL)
```

---

## Quick Start for Remaining Services

### For athena-web:

1. Read: `C:\dev\Athena\V2\06_BROWSER_RENDERING.md`
2. Copy implementation from `12_IMPLEMENTATION_CHECKLIST.md` lines 1806-2050
3. Create: `C:\dev\Athena\athena-v2\athena-web\src\index.ts`
4. Update: `C:\dev\Athena\athena-v2\athena-web\wrangler.toml` (replace IDs)
5. Deploy: `cd athena-web && wrangler deploy`

### For athena-jobs:

1. Read: `C:\dev\Athena\V2\05_WORKFLOWS.md` and `07_QUEUES_DLQ.md`
2. Create structure:
   ```
   athena-jobs/src/
   ├── index.ts (main entry point)
   ├── consumers/
   │   ├── task-consumer.ts
   │   ├── notification-consumer.ts
   │   ├── llm-consumer.ts
   │   ├── web-consumer.ts
   │   └── dlq-consumer.ts
   └── workflows/
       ├── research-workflow.ts
       ├── trading-workflow.ts
       ├── deployment-workflow.ts
       └── triage-workflow.ts
   ```
3. Copy implementations from `12_IMPLEMENTATION_CHECKLIST.md`
4. Update wrangler.toml (replace IDs)
5. Deploy: `cd athena-jobs && wrangler deploy`

### For athena-agents:

1. Read: `C:\dev\Athena\V2\04_AGENTS_SDK.md`
2. Create structure:
   ```
   athena-agents/src/
   ├── index.ts (DO exports)
   └── agents/
       ├── athena-chief.ts
       ├── department-engineering.ts
       ├── department-trading.ts
       ├── department-research.ts
       └── worker-agent.ts
   ```
3. Copy AthenaChief implementation from `12_IMPLEMENTATION_CHECKLIST.md` lines 1052-1441
4. Implement department and worker agents
5. Update wrangler.toml (add DO bindings)
6. Deploy: `cd athena-agents && wrangler deploy`

### For athena-core:

1. Read: `C:\dev\Athena\V2\03_SERVICE_BINDINGS.md`
2. Create structure:
   ```
   athena-core/src/
   ├── index.ts (main router)
   ├── routes/
   │   ├── tasks.ts
   │   ├── agents.ts
   │   └── proxies.ts
   └── middleware/
       ├── auth.ts
       └── cors.ts
   ```
3. Copy implementation from `12_IMPLEMENTATION_CHECKLIST.md` lines 634-913
4. Add service binding handlers
5. Deploy: `cd athena-core && wrangler deploy`

---

## Testing After Each Service

After deploying each service, test it:

### athena-web test:
```bash
curl -X POST https://athena-web.YOUR_SUBDOMAIN.workers.dev/scrape \
  -H "Content-Type: application/json" \
  -d '{"targetUrl": "https://example.com", "options": {}}'
```

### athena-jobs test:
```bash
# Check queue is listening
wrangler queues list
```

### athena-agents test:
```bash
# Test via athena-core after it's deployed
curl https://athena-core.YOUR_SUBDOMAIN.workers.dev/api/v2/agents
```

### athena-core test:
```bash
curl https://athena-core.YOUR_SUBDOMAIN.workers.dev/health
```

---

## Verification Checklist

After implementing all services:

- [ ] All services deployed successfully
- [ ] Service bindings work (athena-core can call all services)
- [ ] D1 queries return data with bookmarks
- [ ] AI Gateway routes to DeepSeek (check cf-aig-step header)
- [ ] Browser Rendering captures screenshots
- [ ] Queues process messages
- [ ] Workflows execute and survive restarts
- [ ] Agents respond to messages
- [ ] HITL approval gates pause execution
- [ ] WebSocket updates reach dashboard

---

## Dashboard Integration (After Core Services)

Once all services are deployed:

1. Read: `C:\dev\Athena\V2\11_DASHBOARD_INTEGRATION.md`
2. In dashboard repo (`C:\dev\.cloudflare`):
   - Create routes in `services/ui/src/routes/agents/athena/`
   - Add AthenaAPI client class
   - Create components (TaskCard, WorkerTree)
3. Test dashboard connection to athena-core

---

## Cost Optimization Tips

1. **Index aggressively** - Every D1 query benefits from proper indexes
2. **Use caching** - Enable cf-aig-cache-ttl for deterministic prompts
3. **Batch operations** - Reduce round-trips with D1 batch queries
4. **Monitor rows_read** - Alert on unexpected D1 cost spikes
5. **Use DeepSeek** - It's FREE and handles 99% of requests

---

## Need Help?

1. **Check documentation:** All specs are in `C:\dev\Athena\V2\`
2. **Reference implementation:** `12_IMPLEMENTATION_CHECKLIST.md` has complete code examples
3. **Review completed services:**
   - `athena-memory/src/index.ts` - D1 Sessions pattern
   - `athena-llm/src/index.ts` - AI Gateway pattern
4. **Follow setup guide:** `SETUP_GUIDE.md` for deployment steps

---

## Estimated Total Time

- athena-web: 4-6 hours
- athena-jobs: 8-12 hours
- athena-agents: 10-15 hours
- athena-core: 6-8 hours
- Testing & integration: 4-6 hours

**Total: 32-47 hours of focused development**

Can be split across multiple sessions. Each service is independently testable.
