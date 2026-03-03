/**
 * Athena Jobs - Task Processors
 * Handles long-running autonomous workflows
 */

export interface Env {
  DB: D1Database;
  LLM_SERVICE: any;
  MEMORY_SERVICE: any;
  WEB_SERVICE: any;
  NOTIFICATION_QUEUE: Queue;
  TELEGRAM_BOT_TOKEN?: string;
  TELEGRAM_CHAT_ID?: string;
}

export interface TaskMessage {
  task_id: string;
  department: string;
  description: string;
  priority: number;
  metadata?: Record<string, any>;
}

// ===========================================
// Research Task Processor
// ===========================================

export async function processResearchTask(msg: TaskMessage, env: Env): Promise<void> {
  console.log(`[Research] Starting task ${msg.task_id}`);

  // Step 1: Break down research into queries
  await updateTaskProgress(msg.task_id, 10, 'Analyzing research requirements', env);

  const planningPrompt = `You are a research agent. Analyze this task and create a research plan:

Task: ${msg.description}

Respond with JSON:
{
  "research_areas": ["area1", "area2", "area3"],
  "key_questions": ["question1", "question2"],
  "information_sources": ["source_type1", "source_type2"]
}`;

  const planResult = await env.LLM_SERVICE.complete({
    prompt: planningPrompt,
    metadata: { taskId: msg.task_id, step: 'planning' },
  });

  let researchPlan: any;
  try {
    const jsonMatch = planResult.content.match(/\{[\s\S]*\}/);
    researchPlan = jsonMatch ? JSON.parse(jsonMatch[0]) : { research_areas: [], key_questions: [] };
  } catch (e) {
    researchPlan = { research_areas: ['general research'], key_questions: [] };
  }

  // Step 2: Research each area (max 5 to avoid timeout)
  const researchFindings: any[] = [];
  const areasToResearch = (researchPlan.research_areas || []).slice(0, 5);

  // Progress milestones: 10% → 25%, 50%, 75% → 85%
  const progressMilestones = [25, 50, 75];

  for (let i = 0; i < areasToResearch.length; i++) {
    const area = areasToResearch[i];
    // Map areas to specific milestone percentages
    const progress = i < progressMilestones.length
      ? progressMilestones[i]
      : 75 + Math.floor(((i - progressMilestones.length + 1) / (areasToResearch.length - progressMilestones.length + 1)) * 10);

    await updateTaskProgress(
      msg.task_id,
      progress,
      `Researching: ${area}`,
      env
    );

    console.log(`[Research] Area ${i + 1}/${areasToResearch.length}: ${area}`);

    try {
      // Use LLM to research this area
      const researchPrompt = `Research this topic comprehensively based on your knowledge:

Topic: ${area}

Context: ${msg.description}

Provide detailed information covering:
1. Current state and best practices
2. Common patterns and approaches
3. Key considerations and trade-offs
4. Recommended resources or references
5. Potential challenges and solutions`;

      const finding = await env.LLM_SERVICE.complete({
        prompt: researchPrompt,
        metadata: { taskId: msg.task_id, step: `research_${i}`, area },
      });

      researchFindings.push({
        area,
        findings: finding.content,
        timestamp: new Date().toISOString(),
      });

      // Store intermediate result
      await env.DB.prepare(`
        INSERT INTO research_results (id, task_id, area, findings, created_at)
        VALUES (?, ?, ?, ?, datetime('now'))
      `).bind(
        crypto.randomUUID(),
        msg.task_id,
        area,
        finding.content
      ).run();

    } catch (error: any) {
      console.error(`[Research] Failed to research ${area}:`, error);
      researchFindings.push({
        area,
        findings: `Research failed: ${error.message}`,
        timestamp: new Date().toISOString(),
      });
    }
  }

  // Step 3: Synthesize all findings
  await updateTaskProgress(msg.task_id, 85, 'Synthesizing research findings', env);

  const synthesisPrompt = `Synthesize these research findings into a comprehensive report:

Original Task: ${msg.description}

Research Findings:
${researchFindings.map((f, i) => `\n## ${i + 1}. ${f.area}\n\n${f.findings}`).join('\n\n---\n')}

Create a structured report with:
# Executive Summary
[2-3 paragraph overview]

# Key Findings
[Bullet points of most important discoveries]

# Detailed Analysis
[Organized by research area with insights]

# Recommendations
[Actionable next steps based on research]

# Conclusion
[Final synthesis and path forward]`;

  const synthesis = await env.LLM_SERVICE.complete({
    prompt: synthesisPrompt,
    metadata: { taskId: msg.task_id, step: 'synthesis' },
  });

  // Step 4: Store final result
  await updateTaskProgress(msg.task_id, 95, 'Finalizing research report', env);

  const finalReport = {
    summary: `Research completed on: ${msg.description}`,
    areas_researched: areasToResearch.length,
    report: synthesis.content,
    findings: researchFindings,
    completed_at: new Date().toISOString(),
  };

  await env.DB.prepare(`
    UPDATE tasks
    SET result = ?,
        status = 'completed',
        completed_at = datetime('now'),
        updated_at = datetime('now')
    WHERE id = ?
  `).bind(JSON.stringify(finalReport), msg.task_id).run();

  // Step 5: Send completion notification
  await updateTaskProgress(msg.task_id, 100, 'Research completed', env);

  // Smart truncation - find last complete sentence within limit
  const truncateToSentence = (text: string, maxLength: number): string => {
    if (text.length <= maxLength) return text;
    const truncated = text.substring(0, maxLength);
    const lastPeriod = truncated.lastIndexOf('.');
    const lastNewline = truncated.lastIndexOf('\n');
    const cutPoint = Math.max(lastPeriod, lastNewline);
    return cutPoint > 0 ? truncated.substring(0, cutPoint + 1) : truncated + '...';
  };

  // Extract executive summary or first paragraph
  const summaryMatch = synthesis.content.match(/##\s*Executive Summary\s*\n\n([\s\S]*?)(?=\n##|$)/i);
  const summary = summaryMatch ? summaryMatch[1].trim() : synthesis.content;
  const truncatedSummary = truncateToSentence(summary, 800);

  await env.NOTIFICATION_QUEUE.send({
    type: 'telegram',
    message: `✅ **Research Completed**\n\n**Task:** ${msg.description.substring(0, 100)}...\n\n**Areas Researched:** ${areasToResearch.join(', ')}\n\n**Key Findings:**\n${truncatedSummary}\n\n📊 **Report Details:**\n• Areas: ${areasToResearch.length}\n• Findings: ${researchFindings.length}\n• Status: Saved to database\n• Task ID: \`${msg.task_id}\``,
    priority: 'high',
  });

  console.log(`[Research] Task ${msg.task_id} completed successfully`);
}

// ===========================================
// Engineering Task Processor
// ===========================================

export async function processEngineeringTask(msg: TaskMessage, env: Env): Promise<void> {
  console.log(`[Engineering] Starting task ${msg.task_id}`);

  // Step 1: Create implementation plan
  await updateTaskProgress(msg.task_id, 10, 'Creating implementation plan', env);

  const planningPrompt = `You are an engineering agent. Create a detailed implementation plan for this task:

Task: ${msg.description}

Respond with JSON:
{
  "phases": [
    {
      "name": "Phase 1: Database Schema",
      "tasks": ["Create tables", "Add indexes", "Write migrations"],
      "estimated_hours": 2
    },
    {
      "name": "Phase 2: Core Logic",
      "tasks": ["Implement classes", "Add methods", "Write tests"],
      "estimated_hours": 8
    }
  ],
  "database_changes": {
    "new_tables": ["table1", "table2"],
    "migrations_needed": ["migration description"]
  },
  "files_to_create": [
    {"path": "src/agents/dev-devin.ts", "purpose": "CTO agent implementation"}
  ],
  "tests_needed": ["Unit tests for X", "Integration tests for Y"],
  "deployment_steps": ["Deploy to staging", "Run tests", "Deploy to production"]
}`;

  const planResult = await env.LLM_SERVICE.complete({
    prompt: planningPrompt,
    metadata: { taskId: msg.task_id, step: 'planning' },
  });

  let implementationPlan: any;
  try {
    const jsonMatch = planResult.content.match(/\{[\s\S]*\}/);
    implementationPlan = jsonMatch ? JSON.parse(jsonMatch[0]) : { phases: [] };
  } catch (e) {
    implementationPlan = { phases: [], summary: planResult.content };
  }

  // Step 2: Generate code for each phase
  const generatedCode: any[] = [];
  const phases = implementationPlan.phases || [];

  for (let i = 0; i < phases.length && i < 10; i++) {
    const phase = phases[i];
    const progress = 10 + Math.floor((i / phases.length) * 80);

    await updateTaskProgress(
      msg.task_id,
      progress,
      `${phase.name || `Phase ${i + 1}`}`,
      env
    );

    console.log(`[Engineering] ${phase.name || `Phase ${i + 1}`}`);

    try {
      // Generate code for this phase
      const codegenPrompt = `Generate code for this implementation phase:

Task: ${msg.description}

Phase: ${phase.name}
Tasks: ${(phase.tasks || []).join(', ')}

Generate complete, production-ready TypeScript code with:
1. Full implementation (no placeholders)
2. Proper TypeScript types
3. Error handling
4. Comments explaining complex logic
5. Following existing Athena V2 patterns

If this is a database phase, generate SQL migrations.
If this is a code phase, generate complete TypeScript.`;

      const codeResult = await env.LLM_SERVICE.complete({
        prompt: codegenPrompt,
        metadata: { taskId: msg.task_id, step: `codegen_${i}`, phase: phase.name },
      });

      generatedCode.push({
        phase: phase.name,
        code: codeResult.content,
        tasks: phase.tasks,
        timestamp: new Date().toISOString(),
      });

    } catch (error: any) {
      console.error(`[Engineering] Failed to generate code for ${phase.name}:`, error);
      generatedCode.push({
        phase: phase.name,
        code: null,
        error: error.message,
        timestamp: new Date().toISOString(),
      });
    }
  }

  // Step 3: Create final implementation summary
  await updateTaskProgress(msg.task_id, 95, 'Finalizing implementation plan', env);

  const finalResult = {
    summary: `Implementation plan created for: ${msg.description}`,
    plan: implementationPlan,
    generated_code: generatedCode,
    ready_for_deployment: false,
    next_steps: [
      'Review generated code',
      'Create necessary files',
      'Run tests',
      'Deploy to staging',
      'Verify functionality',
      'Deploy to production',
    ],
    completed_at: new Date().toISOString(),
  };

  await env.DB.prepare(`
    UPDATE tasks
    SET result = ?,
        status = 'completed',
        completed_at = datetime('now'),
        updated_at = datetime('now')
    WHERE id = ?
  `).bind(JSON.stringify(finalResult), msg.task_id).run();

  // Step 4: Send completion notification
  await updateTaskProgress(msg.task_id, 100, 'Engineering plan completed', env);

  // List phase names for context
  const phaseNames = phases.map((p: any, i: number) => `${i + 1}. ${p.name || `Phase ${i + 1}`}`).join('\n');
  const successfulModules = generatedCode.filter((c: any) => c.code).length;
  const failedModules = generatedCode.length - successfulModules;

  await env.NOTIFICATION_QUEUE.send({
    type: 'telegram',
    message: `🛠️ **Engineering Plan Completed**\n\n**Task:** ${msg.description.substring(0, 100)}...\n\n**Implementation Phases:**\n${phaseNames}\n\n📦 **Deliverables:**\n• Code Modules: ${successfulModules} generated${failedModules > 0 ? `, ${failedModules} failed` : ''}\n• Database Changes: ${implementationPlan.database_changes?.new_tables?.length || 0} new tables\n• Files to Create: ${implementationPlan.files_to_create?.length || 0}\n• Tests Needed: ${implementationPlan.tests_needed?.length || 0}\n\n✅ Ready for human review and deployment\n📋 Task ID: \`${msg.task_id}\``,
    priority: 'high',
  });

  console.log(`[Engineering] Task ${msg.task_id} completed successfully`);
}

// ===========================================
// Helper Functions
// ===========================================

async function updateTaskProgress(
  taskId: string,
  progress: number,
  message: string,
  env: Env
): Promise<void> {
  const metadata = {
    progress,
    last_update: message,
    updated_at: new Date().toISOString(),
  };

  await env.DB.prepare(`
    UPDATE tasks
    SET metadata = ?, updated_at = datetime('now')
    WHERE id = ?
  `).bind(JSON.stringify(metadata), taskId).run();

  console.log(`[Progress] ${taskId}: ${progress}% - ${message}`);

  // Send notification for major milestones
  if (progress === 25 || progress === 50 || progress === 75) {
    await env.NOTIFICATION_QUEUE.send({
      type: 'telegram',
      message: `⏳ **Progress Update**\n\nTask: ${taskId}\nProgress: ${progress}%\nStatus: ${message}`,
      priority: 'medium',
    });
  }
}
