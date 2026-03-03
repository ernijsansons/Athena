# Athena V2 - AI Chief of Staff

A hierarchical AI agent orchestration system built on Cloudflare's platform-native features.

## 🎯 Project Status

### ✅ Completed (Foundation)
- Complete project structure and configuration
- Database schema with indexes and FTS
- **athena-memory** - D1 Sessions API + Vectorize semantic search
- **athena-llm** - AI Gateway with automatic fallback (DeepSeek → Kimi → MiniMax)
- Comprehensive setup and deployment guides

### ⏳ In Progress
- **athena-web** - Browser Rendering with Puppeteer
- **athena-jobs** - Queues, Workflows, and scheduled tasks
- **athena-agents** - Durable Objects with Agents SDK
- **athena-core** - API Gateway and service orchestration

## 📁 Project Structure

```
athena-v2/
├── athena-core/          # API Gateway (pending)
├── athena-llm/           # AI Gateway wrapper ✅
├── athena-web/           # Browser automation (pending)
├── athena-memory/        # D1 + Vectorize ✅
├── athena-jobs/          # Queues + Workflows (pending)
├── athena-agents/        # Durable Objects (pending)
├── schema/               # Database schema ✅
│   ├── athena-schema.sql
│   ├── athena-indexes.sql
│   ├── athena-fts.sql
│   └── athena-seed.sql
├── SETUP_GUIDE.md       # Complete setup instructions ✅
├── REMAINING_WORK.md    # Next steps and implementation guide ✅
└── README.md            # This file
```

## 🚀 Quick Start

### 1. Review Documentation
All technical specifications are in `C:\dev\Athena\V2\`:
- `CLAUDE.md` - Project overview and conventions
- `00_ATHENA_V2_MASTER_PLAN.md` - Architecture overview
- `12_IMPLEMENTATION_CHECKLIST.md` - Day-by-day implementation guide

### 2. Create Cloudflare Resources
Follow the complete guide in `SETUP_GUIDE.md`:
```bash
# Create D1 database
wrangler d1 create athena-main

# Create KV namespaces
wrangler kv:namespace create "CACHE"
wrangler kv:namespace create "SESSIONS"

# Create R2 buckets
wrangler r2 bucket create athena-screenshots
wrangler r2 bucket create athena-results
wrangler r2 bucket create athena-archive
wrangler r2 bucket create athena-backups

# Create queues
wrangler queues create athena-tasks
wrangler queues create athena-notifications
wrangler queues create athena-llm-requests
wrangler queues create athena-web-requests
wrangler queues create athena-dlq

# Create Vectorize indexes
wrangler vectorize create athena-skills --dimensions=768 --metric=cosine
wrangler vectorize create athena-tasks --dimensions=768 --metric=cosine
wrangler vectorize create athena-lessons --dimensions=768 --metric=cosine
```

### 3. Initialize Database
```bash
# Apply schema
wrangler d1 execute athena-main --file=schema/athena-schema.sql
wrangler d1 execute athena-main --file=schema/athena-indexes.sql
wrangler d1 execute athena-main --file=schema/athena-fts.sql
wrangler d1 execute athena-main --file=schema/athena-seed.sql
```

### 4. Update Configuration
Update all `wrangler.toml` files with your resource IDs:
- Replace `database_id` with your D1 database ID
- Replace KV namespace IDs
- Update `AI_GATEWAY_ACCOUNT_ID` with your Cloudflare Account ID

### 5. Set Secrets
```bash
# For athena-llm
cd athena-llm
wrangler secret put DEEPSEEK_API_KEY
wrangler secret put KIMI_API_KEY
wrangler secret put MINIMAX_API_KEY
cd ..

# For athena-core (when implementing)
cd athena-core
wrangler secret put ADMIN_SECRET
wrangler secret put JWT_SECRET
cd ..
```

### 6. Deploy Services
```bash
# Deploy in dependency order
cd athena-memory && wrangler deploy && cd ..
cd athena-llm && wrangler deploy && cd ..
# Continue with remaining services as implemented
```

## 🧪 Testing

### Test athena-memory
```bash
curl -X POST https://athena-memory.YOUR_SUBDOMAIN.workers.dev/query \
  -H "Content-Type: application/json" \
  -d '{
    "sql": "SELECT * FROM agents LIMIT 5",
    "options": {"sessionMode": "first-primary"}
  }'
```

### Test athena-llm
```bash
curl -X POST https://athena-llm.YOUR_SUBDOMAIN.workers.dev/complete \
  -H "Content-Type: application/json" \
  -d '{
    "prompt": "Hello, who are you?",
    "metadata": {"taskType": "test"}
  }'
```

## 📊 Architecture

### Service Dependencies
```
athena-core (API Gateway)
├── athena-llm (AI Gateway)
├── athena-memory (D1 + Vectorize)
├── athena-web (Browser Rendering)
├── athena-jobs (Queues + Workflows)
└── athena-agents (Durable Objects)
```

### LLM Fallback Chain
```
Request → AI Gateway → DeepSeek (primary, FREE)
                    ↓ (if fails)
                    Kimi 2.5 (backup)
                    ↓ (if fails)
                    MiniMax 2.5 (fallback)
```

### D1 Sessions Strategy
- **first-primary**: Dashboard initial loads (guaranteed fresh)
- **first-unconstrained**: Analytics, reports (can use replica)
- **bookmark-based**: Pagination (preserves consistency)

## 💰 Cost Estimate

### Development (100 tasks/month)
- Workers: Free tier
- D1: Free tier
- AI Gateway: $0 (DeepSeek is FREE)
- **Total: ~$0/month**

### Production (10,000 tasks/month)
- Workers: ~$5/month
- D1: ~$3/month
- Vectorize: ~$2/month
- R2: ~$1/month
- AI Gateway: ~$0 (DeepSeek)
- **Total: ~$11/month**

## 📚 Key Features

### Completed Features
- ✅ **D1 Sessions API** - Sequential consistency with global replicas
- ✅ **AI Gateway** - Multi-provider LLM routing with fallback
- ✅ **Vectorize** - Semantic search for skills, tasks, lessons
- ✅ **Workers AI** - Embeddings generation
- ✅ **Full-Text Search** - FTS5 on skills and tasks

### Pending Features
- ⏳ **Browser Rendering** - Puppeteer-based web scraping
- ⏳ **Durable Workflows** - Long-running tasks that survive crashes
- ⏳ **Agents SDK** - Hierarchical agent coordination
- ⏳ **HITL Approval Gates** - Human-in-the-loop for sensitive operations
- ⏳ **Scheduled Tasks** - Daily briefings, health checks, backups

## 📖 Documentation

### Setup & Deployment
- `SETUP_GUIDE.md` - Complete setup instructions with CLI commands
- `REMAINING_WORK.md` - Implementation guide for pending services

### Technical Specifications (in C:\dev\Athena\V2\)
- `01_AI_GATEWAY.md` - LLM routing and caching
- `02_D1_SESSIONS_REPLICATION.md` - Database consistency
- `03_SERVICE_BINDINGS.md` - Microservice architecture
- `04_AGENTS_SDK.md` - Agent coordination
- `05_WORKFLOWS.md` - Durable workflows
- `06_BROWSER_RENDERING.md` - Web automation
- `07_QUEUES_DLQ.md` - Message handling
- `08_D1_TIME_TRAVEL.md` - Backup and recovery
- `09_WRANGLER_CONFIG.md` - Configuration reference
- `10_D1_SCHEMA.md` - Database schema
- `11_DASHBOARD_INTEGRATION.md` - UI integration
- `12_IMPLEMENTATION_CHECKLIST.md` - Day-by-day guide
- `13_COST_MODEL.md` - Cost analysis

## 🔧 Development

### Local Development
```bash
# Run service locally
cd athena-memory
wrangler dev --local

# View logs
wrangler tail athena-memory
```

### Deployment
```bash
# Deploy single service
cd athena-llm
wrangler deploy

# Deploy all (when complete)
./deploy-all.sh
```

## 🎯 Next Steps

1. **Implement remaining services** - Follow `REMAINING_WORK.md`
2. **Test integration** - Verify service bindings work
3. **Dashboard integration** - Connect to SvelteKit UI
4. **Monitor costs** - Track D1 rows_read and LLM usage

## 📞 Support

For implementation guidance:
1. Review specifications in `C:\dev\Athena\V2\`
2. Check `SETUP_GUIDE.md` for setup issues
3. Reference `REMAINING_WORK.md` for implementation patterns
4. Look at completed services for code examples

## 🔐 Security

- Never commit secrets to version control
- Use `wrangler secret put` for sensitive data
- HITL gates required for:
  - Budget approvals > $10
  - Production deployments
  - Data deletions
  - Trading operations

## 📝 License

MIT

## 🙏 Acknowledgments

Built with:
- Cloudflare Workers & Platform
- TypeScript
- D1 (SQLite)
- Vectorize
- AI Gateway
- Durable Objects
- Workflows

---

**Version:** 2.0
**Status:** Foundation Complete, Services In Progress
**Last Updated:** February 24, 2026
