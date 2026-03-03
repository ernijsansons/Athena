/**
 * Athena Agents Service
 * Durable Objects for agent coordination
 * Simplified implementation - ready for Agents SDK upgrade
 */

export interface Env {
  DB: D1Database;
  LLM_SERVICE: any;
  MEMORY_SERVICE: any;
  JOBS_SERVICE: any;
  ATHENA_CHIEF: DurableObjectNamespace;
  DEPARTMENT_ENGINEERING: DurableObjectNamespace;
  DEPARTMENT_TRADING: DurableObjectNamespace;
  DEPARTMENT_RESEARCH: DurableObjectNamespace;
  WORKER_AGENT: DurableObjectNamespace;
  NOTIFICATION_QUEUE: Queue;
  TASK_QUEUE: Queue;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    // CORS handling
    if (request.method === 'OPTIONS') {
      return new Response(null, {
        headers: {
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
          'Access-Control-Allow-Headers': 'Content-Type',
        },
      });
    }

    try {
      // Route to appropriate agent
      if (url.pathname.startsWith('/athena-chief')) {
        const id = env.ATHENA_CHIEF.idFromName('singleton');
        const stub = env.ATHENA_CHIEF.get(id);
        return stub.fetch(request);
      }

      if (url.pathname.startsWith('/department')) {
        const department = url.searchParams.get('department');
        if (!department) {
          return Response.json({ error: 'Department parameter required' }, { status: 400 });
        }

        const ns = getDepartmentNamespace(department, env);
        const id = ns.idFromName(department);
        const stub = ns.get(id);
        return stub.fetch(request);
      }

      if (url.pathname === '/health') {
        return Response.json({ status: 'healthy', service: 'athena-agents' });
      }

      return new Response('Not Found', { status: 404 });
    } catch (error: any) {
      console.error('[athena-agents] Error:', error);
      return Response.json(
        { error: error.message || 'Internal server error' },
        { status: 500 }
      );
    }
  },

  // RPC methods for service bindings
  async sendMessage(params: { agentId: string; message: string; chatId?: string }, env: Env): Promise<any> {
    const id = env.ATHENA_CHIEF.idFromName('singleton');
    const stub = env.ATHENA_CHIEF.get(id);
    return stub.fetch(new Request('https://internal/message', {
      method: 'POST',
      body: JSON.stringify({
        message: params.message,
        chatId: params.chatId,
      }),
    })).then(r => r.json());
  },

  async getAgentStatus(params: { agentId: string }, env: Env): Promise<any> {
    const id = env.ATHENA_CHIEF.idFromName('singleton');
    const stub = env.ATHENA_CHIEF.get(id);
    return stub.fetch(new Request('https://internal/status')).then(r => r.json());
  },
};

function getDepartmentNamespace(department: string, env: Env): DurableObjectNamespace {
  switch (department) {
    case 'engineering':
      return env.DEPARTMENT_ENGINEERING;
    case 'trading':
      return env.DEPARTMENT_TRADING;
    case 'research':
      return env.DEPARTMENT_RESEARCH;
    default:
      throw new Error(`Unknown department: ${department}`);
  }
}

// ===========================================
// Athena Chief - Master Agent
// ===========================================

export class AthenaChief implements DurableObject {
  private state: DurableObjectState;
  private env: Env;

  constructor(state: DurableObjectState, env: Env) {
    this.state = state;
    this.env = env;
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);

    try {
      switch (url.pathname) {
        case '/message':
          return await this.handleMessage(request);
        case '/status':
          return await this.getStatus();
        case '/delegate':
          return await this.delegateTask(request);
        default:
          return Response.json({ error: 'Not found' }, { status: 404 });
      }
    } catch (error: any) {
      return Response.json({ error: error.message }, { status: 500 });
    }
  }

  private async handleMessage(request: Request): Promise<Response> {
    const { message, chatId } = await request.json<{ message: string; chatId?: string }>();

    // Store message in state
    const messages = (await this.state.storage.get<any[]>('messages')) || [];
    messages.push({
      role: 'user',
      content: message,
      chatId,
      timestamp: new Date().toISOString(),
    });

    // First, check if this is a simple conversational query that should be answered directly
    const isSimpleQuery = this.isSimpleConversationalQuery(message);

    if (isSimpleQuery) {
      // Handle simple queries directly without delegation analysis
      const directResponse = await this.handleSimpleQuery(message);
      messages.push({
        role: 'assistant',
        content: directResponse,
        timestamp: new Date().toISOString(),
      });
      await this.state.storage.put('messages', messages);

      return Response.json({
        response: directResponse,
        cost: { total: 0 },
        messageCount: messages.length,
        delegated: false,
        directResponse: true,
      });
    }

    // Analyze task and determine delegation
    const analysisPrompt = `You are Athena, Chief of Staff AI for ERLVINC.

Analyze this user request and determine if it requires delegation to departments OR if you can answer it directly.

User request: "${message}"

Departments available:
- research: Information gathering, documentation, architecture research, web scraping
- engineering: Code development, implementation, testing, deployment
- trading: Market analysis (not needed for this task)

IMPORTANT: If this is a simple question you can answer directly (status queries, explanations, greetings, general questions about capabilities), set requires_delegation to false and provide a helpful direct response.

Only delegate if the task requires actual work like:
- Creating files, code, or documentation
- Researching specific technical topics
- Performing web scraping or data gathering
- Implementing features or fixing bugs

Respond in JSON format:
{
  "requires_delegation": true/false,
  "departments": ["research", "engineering"],
  "task_breakdown": {
    "research": "Specific research task description",
    "engineering": "Specific engineering task description"
  },
  "priority": 1-10,
  "estimated_hours": number,
  "response_to_user": "Your response to the user - make this helpful and complete"
}`;

    const analysis = await this.env.LLM_SERVICE.complete({
      prompt: analysisPrompt,
      metadata: { agentId: 'athena-chief', taskType: 'task_analysis' },
    });

    // Parse JSON response
    let taskPlan: any;
    try {
      const jsonMatch = analysis.content.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        taskPlan = JSON.parse(jsonMatch[0]);
      }
    } catch (e) {
      console.error('[AthenaChief] Failed to parse task analysis:', e);
      taskPlan = { requires_delegation: false, response_to_user: analysis.content };
    }

    // Store assistant response
    messages.push({
      role: 'assistant',
      content: taskPlan.response_to_user || analysis.content,
      timestamp: new Date().toISOString(),
    });
    await this.state.storage.put('messages', messages);

    // If delegation required, create tasks and delegate
    if (taskPlan.requires_delegation && taskPlan.task_breakdown) {
      const delegationResults = [];

      for (const [dept, taskDesc] of Object.entries(taskPlan.task_breakdown)) {
        if (!taskDesc || typeof taskDesc !== 'string') continue;

        try {
          // Create task in database - include chatId for response routing
          const taskId = crypto.randomUUID();
          await this.env.DB.prepare(`
            INSERT INTO tasks (id, description, status, priority, department, metadata, created_at)
            VALUES (?, ?, 'pending', ?, ?, ?, datetime('now'))
          `).bind(taskId, taskDesc, taskPlan.priority || 5, dept, JSON.stringify({ chatId })).run();

          // Delegate to department DO
          const deptNamespace = getDepartmentNamespace(dept, this.env);
          const deptId = deptNamespace.idFromName(dept);
          const deptStub = deptNamespace.get(deptId);

          // Send task to department with chatId for response routing
          await deptStub.fetch(new Request('https://internal/task', {
            method: 'POST',
            body: JSON.stringify({
              taskId,
              description: taskDesc,
              priority: taskPlan.priority || 5,
              estimatedHours: taskPlan.estimated_hours,
              metadata: { chatId },
            }),
          }));

          delegationResults.push({ department: dept, taskId, status: 'delegated' });

          console.log(`[AthenaChief] Delegated task ${taskId} to ${dept} (chatId: ${chatId})`);
        } catch (error: any) {
          console.error(`[AthenaChief] Failed to delegate to ${dept}:`, error);
          delegationResults.push({ department: dept, status: 'failed', error: error.message });
        }
      }

      // Send Telegram notification
      try {
        // Extract first sentence or use truncated description
        const taskSummary = message.split('\n')[0].substring(0, 150);
        const deptList = delegationResults.map(r => `• ${r.department.charAt(0).toUpperCase() + r.department.slice(1)}: ${r.status}`).join('\n');

        await this.env.NOTIFICATION_QUEUE.send({
          type: 'telegram',
          message: `🎯 **Task Delegated to ${delegationResults.length} Department${delegationResults.length > 1 ? 's' : ''}**\n\n**Task:** ${taskSummary}${message.length > 150 ? '...' : ''}\n\n**Departments:**\n${deptList}\n\n📊 **Details:**\n• Priority: ${taskPlan.priority || 5}/10\n• Estimated: ${taskPlan.estimated_hours || 'TBD'} hours\n• Status: Queued for processing`,
          priority: 'high',
        });
      } catch (e) {
        console.error('[AthenaChief] Failed to send notification:', e);
      }
    }

    return Response.json({
      response: taskPlan.response_to_user || analysis.content,
      cost: analysis.cost,
      messageCount: messages.length,
      delegated: taskPlan.requires_delegation || false,
    });
  }

  private async delegateTask(request: Request): Promise<Response> {
    const { description, department, priority } = await request.json<{
      description: string;
      department: string;
      priority: number;
    }>();

    // Create task in database
    const taskId = crypto.randomUUID();
    await this.env.DB.prepare(`
      INSERT INTO tasks (id, description, status, priority, department, created_at)
      VALUES (?, ?, 'pending', ?, ?, datetime('now'))
    `).bind(taskId, description, priority, department).run();

    // Queue task for processing
    await this.env.JOBS_SERVICE.TASK_QUEUE.send({
      type: 'task',
      task_id: taskId,
      action: 'process',
      priority,
      department,
      payload: { description },
    });

    // Send notification
    await this.env.NOTIFICATION_QUEUE.send({
      type: 'telegram',
      message: `🎯 New task delegated to ${department}\n\nTask ID: ${taskId}\nDescription: ${description}\nPriority: ${priority}`,
      priority: 'medium',
    });

    return Response.json({
      success: true,
      taskId,
      message: `Task delegated to ${department}`,
    });
  }

  private async getStatus(): Promise<Response> {
    const messages = (await this.state.storage.get<any[]>('messages')) || [];
    const stats = await this.env.DB.prepare(`
      SELECT
        COALESCE(COUNT(*), 0) as total,
        COALESCE(SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END), 0) as completed,
        COALESCE(SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END), 0) as pending,
        COALESCE(SUM(CASE WHEN status = 'in_progress' THEN 1 ELSE 0 END), 0) as in_progress
      FROM tasks
      WHERE DATE(created_at) >= DATE('now', '-7 days')
    `).first<any>();

    return Response.json({
      agent: 'Athena Chief',
      status: 'active',
      messageCount: messages.length,
      taskStats: {
        total: stats?.total ?? 0,
        completed: stats?.completed ?? 0,
        pending: stats?.pending ?? 0,
        in_progress: stats?.in_progress ?? 0,
      },
      lastActivity: messages.length > 0 ? messages[messages.length - 1].timestamp : null,
    });
  }

  // Check if message is a simple conversational query that doesn't need delegation
  private isSimpleConversationalQuery(message: string): boolean {
    const lowerMessage = message.toLowerCase().trim();

    // Simple greetings
    const greetings = ['hi', 'hello', 'hey', 'good morning', 'good afternoon', 'good evening', 'greetings'];
    if (greetings.some(g => lowerMessage === g || lowerMessage.startsWith(g + ' ') || lowerMessage.startsWith(g + ','))) {
      return true;
    }

    // Simple status/health questions
    const statusQueries = [
      'how are you',
      'are you there',
      'are you working',
      'are you online',
      'what can you do',
      'what are your capabilities',
      'who are you',
      'what is your name',
      'introduce yourself',
    ];
    if (statusQueries.some(q => lowerMessage.includes(q))) {
      return true;
    }

    // Questions about Athena's access/abilities (should explain, not delegate)
    const accessQueries = [
      'can you see',
      'can you access',
      'do you have access',
      'are you able to',
      'where you able',  // typo variant
      'can you check',
      'check my',
      'look at my',
      'view my',
    ];
    if (accessQueries.some(q => lowerMessage.includes(q))) {
      return true;
    }

    // Questions that are really asking for explanation
    if (lowerMessage.startsWith('can you') || lowerMessage.startsWith('do you') || lowerMessage.startsWith('are you')) {
      return true;
    }

    // Very short messages are usually conversational
    if (lowerMessage.length < 20 && !lowerMessage.includes('create') && !lowerMessage.includes('build') && !lowerMessage.includes('implement') && !lowerMessage.includes('write') && !lowerMessage.includes('deploy')) {
      return true;
    }

    return false;
  }

  // Handle simple queries with direct responses
  private async handleSimpleQuery(message: string): Promise<string> {
    const lowerMessage = message.toLowerCase().trim();

    // Greetings
    if (['hi', 'hello', 'hey'].some(g => lowerMessage === g || lowerMessage.startsWith(g + ' '))) {
      return `Hello! I'm Athena, your Chief of Staff AI. 🤖

I can help you with:
• **Research** - Gathering information, documentation, architecture research
• **Engineering** - Code development, implementation, deployment
• **Task Management** - Breaking down complex projects into actionable tasks

How can I assist you today?`;
    }

    // Status queries
    if (lowerMessage.includes('how are you') || lowerMessage.includes('are you there')) {
      const stats = await this.env.DB.prepare(`
        SELECT
          COALESCE(COUNT(*), 0) as total,
          COALESCE(SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END), 0) as completed
        FROM tasks
        WHERE DATE(created_at) >= DATE('now', '-1 day')
      `).first<any>();

      return `I'm operational and ready to help! 🚀

**Today's Stats:**
• Tasks processed: ${stats?.total ?? 0}
• Completed: ${stats?.completed ?? 0}

What would you like me to work on?`;
    }

    // Capability queries
    if (lowerMessage.includes('what can you do') || lowerMessage.includes('capabilities')) {
      return `I'm Athena, your AI Chief of Staff. Here's what I can do:

**🔬 Research Department**
• Information gathering and synthesis
• Documentation review
• Architecture research
• Web scraping and data collection

**⚙️ Engineering Department**
• Code development and implementation
• Testing and debugging
• Deployment automation
• Technical documentation

**📋 Task Management**
• Break down complex projects
• Delegate to specialized departments
• Track progress and report status

Just tell me what you need, and I'll either help directly or delegate to the right team!`;
    }

    // Identity queries
    if (lowerMessage.includes('who are you') || lowerMessage.includes('your name') || lowerMessage.includes('introduce yourself')) {
      return `I'm **Athena**, the Chief of Staff AI for ERLVINC. 🏛️

Named after the Greek goddess of wisdom and strategic warfare, I coordinate multiple departments and AI workers to help accomplish complex tasks.

I was built on Cloudflare's edge infrastructure and use advanced LLM capabilities to analyze requests, plan tasks, and deliver results.

How can I serve you today?`;
    }

    // Questions about Cloudflare access
    if (lowerMessage.includes('cloudflare') || lowerMessage.includes('cloudfare')) {
      if (lowerMessage.includes('can you see') || lowerMessage.includes('can you access') || lowerMessage.includes('can you check') || lowerMessage.includes('check my')) {
        return `I have **full API access** to your Cloudflare account through the Global API Key you provided. 🔑

**What I can do:**
• ✅ Deploy and manage Workers
• ✅ Create/modify D1 databases
• ✅ Manage R2 buckets
• ✅ Configure queues
• ✅ Deploy MoltWorkers dynamically

**What would you like me to do?**
For example:
• "List my deployed workers"
• "Check worker health"
• "Deploy a new worker"
• "Show my D1 databases"`;
      }

      if (lowerMessage.includes('where') || lowerMessage.includes('able to access')) {
        return `I access your Cloudflare account through the **Cloudflare API** using:
• Your Global API Key
• Your account email
• Your account ID

All my services run on Cloudflare Workers and can interact with your account's resources. What would you like me to help with?`;
      }
    }

    // Generic "can you" / "do you" / "are you able" questions
    if (lowerMessage.startsWith('can you') || lowerMessage.startsWith('do you') || lowerMessage.startsWith('are you')) {
      // Use LLM for a helpful conversational response
      const response = await this.env.LLM_SERVICE.complete({
        prompt: `You are Athena, Chief of Staff AI for ERLVINC. You run on Cloudflare Workers and coordinate research, engineering, and trading departments.

The user asks: "${message}"

Provide a helpful, conversational response. Be specific about your capabilities:
- You can research topics, analyze data, gather information
- You can help with code development, implementation, deployment
- You can manage tasks and delegate to departments
- You have API access to Cloudflare to manage workers and resources
- You cannot directly browse the web in real-time or access external accounts

Keep your response concise (2-4 sentences).`,
        metadata: { agentId: 'athena-chief', taskType: 'conversational' },
      });
      return response.content;
    }

    // Default for short/simple messages - use LLM for natural response
    const response = await this.env.LLM_SERVICE.complete({
      prompt: `You are Athena, Chief of Staff AI for ERLVINC. Respond helpfully and conversationally to: "${message}"

Keep it brief (1-3 sentences). If the user's intent is unclear, ask what they'd like help with.`,
      metadata: { agentId: 'athena-chief', taskType: 'conversational' },
    });
    return response.content;
  }
}

// ===========================================
// Department Agents
// ===========================================

export class DepartmentAgent implements DurableObject {
  private state: DurableObjectState;
  private env: Env;
  protected department: string;

  constructor(state: DurableObjectState, env: Env, department: string = 'generic') {
    this.state = state;
    this.env = env;
    this.department = department;
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);

    try {
      switch (url.pathname) {
        case '/status':
          return await this.getStatus();
        case '/task':
          return await this.handleTask(request);
        default:
          return Response.json({ error: 'Not found' }, { status: 404 });
      }
    } catch (error: any) {
      return Response.json({ error: error.message }, { status: 500 });
    }
  }

  private async handleTask(request: Request): Promise<Response> {
    const task = await request.json<any>();

    // Store task in state (for tracking)
    const tasks = (await this.state.storage.get<any[]>('tasks')) || [];
    tasks.push({
      ...task,
      status: 'queued',
      queuedAt: new Date().toISOString(),
    });
    await this.state.storage.put('tasks', tasks);

    const chatId = task.metadata?.chatId;
    console.log(`[${this.department}] Received task: ${task.taskId}, chatId: ${chatId}, queuing to athena-jobs`);

    // Queue task to athena-jobs for processing
    // athena-jobs queue consumers will handle the actual work
    try {
      await this.env.TASK_QUEUE.send({
        type: 'task',
        task_id: task.taskId,
        action: 'process',
        priority: task.priority || 5,
        department: this.department,
        description: task.description,
        metadata: {
          ...(task.metadata || {}),
          chatId,  // Ensure chatId is passed for response routing
        },
        payload: task,
      });

      console.log(`[${this.department}] Task ${task.taskId} queued successfully`);
    } catch (error: any) {
      console.error(`[${this.department}] Failed to queue task:`, error);
      throw error;
    }

    return Response.json({
      success: true,
      message: `Task queued for processing by ${this.department} department`,
      taskId: task.taskId,
      status: 'queued',
    });
  }

  private async processTask(task: any): Promise<void> {
    try {
      console.log(`[${this.department}] Processing task: ${task.taskId}`);

      // Update task status to in_progress
      await this.env.DB.prepare(`
        UPDATE tasks SET status = 'in_progress', updated_at = datetime('now')
        WHERE id = ?
      `).bind(task.taskId).run();

      let result: any;

      // Department-specific processing
      if (this.department === 'research') {
        result = await this.processResearchTask(task);
      } else if (this.department === 'engineering') {
        result = await this.processEngineeringTask(task);
      } else {
        result = { status: 'completed', message: 'Generic task processing' };
      }

      // Update task as completed
      await this.env.DB.prepare(`
        UPDATE tasks
        SET status = 'completed',
            result = ?,
            completed_at = datetime('now'),
            updated_at = datetime('now')
        WHERE id = ?
      `).bind(JSON.stringify(result), task.taskId).run();

      // Send completion notification - route to original chat if available
      const chatId = task.metadata?.chatId;
      await this.env.NOTIFICATION_QUEUE.send({
        type: 'telegram',
        message: `✅ **Task Completed**\n\nDepartment: ${this.department}\nTask ID: ${task.taskId}\n\n${result.summary || 'Task completed successfully'}`,
        priority: 'medium',
        chatId,  // Route to original chat
      });

      console.log(`[${this.department}] Task completed: ${task.taskId}`);
    } catch (error: any) {
      console.error(`[${this.department}] Task failed:`, error);

      // Update task as failed
      await this.env.DB.prepare(`
        UPDATE tasks
        SET status = 'failed',
            error = ?,
            updated_at = datetime('now')
        WHERE id = ?
      `).bind(error.message, task.taskId).run();

      // Send failure notification - route to original chat if available
      const failChatId = task.metadata?.chatId;
      await this.env.NOTIFICATION_QUEUE.send({
        type: 'telegram',
        message: `❌ **Task Failed**\n\nDepartment: ${this.department}\nTask ID: ${task.taskId}\n\nError: ${error.message}`,
        priority: 'high',
        chatId: failChatId,  // Route to original chat
      });
    }
  }

  private async processResearchTask(task: any): Promise<any> {
    console.log(`[Research] Starting research for: ${task.description}`);

    // Use LLM to break down research into search queries
    const planningPrompt = `You are a research department agent. Break down this research task into specific actions:

Task: ${task.description}

Provide a JSON response with:
{
  "search_queries": ["query1", "query2", ...],
  "documentation_urls": ["url1", "url2", ...],
  "analysis_needed": "what analysis to perform on gathered info"
}`;

    const plan = await this.env.LLM_SERVICE.complete({
      prompt: planningPrompt,
      metadata: { agentId: `dept-research`, taskId: task.taskId, taskType: 'research_planning' },
    });

    // Parse plan
    let researchPlan: any;
    try {
      const jsonMatch = plan.content.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        researchPlan = JSON.parse(jsonMatch[0]);
      }
    } catch (e) {
      researchPlan = { search_queries: [], documentation_urls: [] };
    }

    // Gather information from web
    const researchResults = [];

    // Search queries (up to 3 to avoid excessive API calls)
    for (const query of (researchPlan.search_queries || []).slice(0, 3)) {
      try {
        const searchResult = await this.env.LLM_SERVICE.complete({
          prompt: `Research query: "${query}"\n\nProvide comprehensive information about this topic based on your knowledge.`,
          metadata: { agentId: `dept-research`, taskId: task.taskId, taskType: 'web_search' },
        });
        researchResults.push({ query, findings: searchResult.content });
      } catch (e) {
        console.error(`[Research] Search failed for "${query}":`, e);
      }
    }

    // Synthesize findings using LLM
    const synthesisPrompt = `Synthesize these research findings into a comprehensive report:

Original Task: ${task.description}

Research Findings:
${researchResults.map((r, i) => `\n${i + 1}. Query: "${r.query}"\nFindings: ${r.findings}`).join('\n\n')}

Provide a structured report with:
1. Executive Summary
2. Key Findings
3. Recommendations
4. Next Steps`;

    const synthesis = await this.env.LLM_SERVICE.complete({
      prompt: synthesisPrompt,
      metadata: { agentId: `dept-research`, taskId: task.taskId, taskType: 'synthesis' },
    });

    return {
      status: 'completed',
      summary: 'Research completed and synthesized',
      report: synthesis.content,
      sources: researchResults.length,
    };
  }

  private async processEngineeringTask(task: any): Promise<any> {
    console.log(`[Engineering] Starting engineering work for: ${task.description}`);

    // Use LLM to generate implementation plan
    const planningPrompt = `You are an engineering department agent. Create an implementation plan for this task:

Task: ${task.description}

Provide a JSON response with:
{
  "files_to_create": [{"path": "...", "purpose": "..."}],
  "files_to_modify": [{"path": "...", "changes": "..."}],
  "database_changes": "description of any DB changes needed",
  "tests_needed": ["test1", "test2"],
  "deployment_steps": ["step1", "step2"]
}`;

    const plan = await this.env.LLM_SERVICE.complete({
      prompt: planningPrompt,
      metadata: { agentId: `dept-engineering`, taskId: task.taskId, taskType: 'implementation_planning' },
    });

    // Parse plan
    let engineeringPlan: any;
    try {
      const jsonMatch = plan.content.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        engineeringPlan = JSON.parse(jsonMatch[0]);
      }
    } catch (e) {
      engineeringPlan = {};
    }

    // For now, return the plan (actual code generation would happen in next phase)
    return {
      status: 'planned',
      summary: 'Implementation plan created',
      plan: engineeringPlan,
      next_steps: 'Ready for code generation and implementation',
    };
  }

  private async getStatus(): Promise<Response> {
    const tasks = (await this.state.storage.get<any[]>('tasks')) || [];

    return Response.json({
      department: this.department,
      status: 'active',
      activeTasks: tasks.filter(t => t.status === 'processing').length,
      completedTasks: tasks.filter(t => t.status === 'completed').length,
    });
  }
}

// Export Durable Object classes for Engineering, Trading, and Research
export class DepartmentEngineeringDO extends DepartmentAgent {
  constructor(state: DurableObjectState, env: Env) {
    super(state, env, 'engineering');
  }
}

export class DepartmentTradingDO extends DepartmentAgent {
  constructor(state: DurableObjectState, env: Env) {
    super(state, env, 'trading');
  }
}

export class DepartmentResearchDO extends DepartmentAgent {
  constructor(state: DurableObjectState, env: Env) {
    super(state, env, 'research');
  }
}

// ===========================================
// Worker Agent (Simplified)
// ===========================================

export class WorkerAgentDO implements DurableObject {
  private state: DurableObjectState;
  private env: Env;

  constructor(state: DurableObjectState, env: Env) {
    this.state = state;
    this.env = env;
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);

    switch (url.pathname) {
      case '/execute':
        return await this.executeTask(request);
      case '/status':
        return await this.getStatus();
      default:
        return Response.json({ error: 'Not found' }, { status: 404 });
    }
  }

  private async executeTask(request: Request): Promise<Response> {
    const task = await request.json<any>();

    // Store execution record
    await this.state.storage.put('current_task', task);
    await this.state.storage.put('status', 'busy');

    return Response.json({
      success: true,
      workerId: this.state.id.toString(),
    });
  }

  private async getStatus(): Promise<Response> {
    const status = (await this.state.storage.get<string>('status')) || 'idle';
    const currentTask = await this.state.storage.get<any>('current_task');

    return Response.json({
      workerId: this.state.id.toString(),
      status,
      currentTask,
    });
  }
}
