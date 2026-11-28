---
name: prompt-maker
description: Production-grade prompt compiler and optimizer that converts brief developer prompts into edge-case-proof, zero-stub specifications with automated test commands and defensive invariants.
---

# Prompt Maker AI Agent Skill

## Purpose
Prompt Maker transforms brief, rough, or incomplete developer requests into rigorous, production-ready AI prompts that force code-generation agents to adhere to:
1. **Zero-Stub Directive**: Complete implementations with zero `// TODO` or placeholder code.
2. **Defensive Invariants**: Negative test paths, network error stubs, schema validation, and boundary conditions.
3. **Deterministic Verification**: Exact terminal commands (e.g. Playwright, Cypress, Vitest, pytest) to verify code correctness.
4. **Accessible Locators**: Enforces role/label locators over brittle CSS/XPath in UI tests.
5. **Secret Scrubbing**: Guarantees zero credentials, API keys, or database passwords leak into target models.

## Usage

### Via CLI
Run `prompt-maker` directly in the workspace terminal:
```bash
# Enhance a rough draft prompt
prompt-maker "test login form with email & password" --use-case ui-testing

# Analyze defects in an instruction
prompt-maker analyze "my sql query is slow" --use-case db-optimization

# Explore learned workspace workflows
prompt-maker learned
```

### Via MCP Server
If Prompt Maker MCP server is running, invoke the available tools:
- `enhance_developer_prompt(raw_prompt, use_case, framework, target_model, tone)`
- `analyze_developer_prompt(raw_prompt, use_case)`
- `get_learned_workflows(project_filter, category)`
- `list_supported_use_cases()`
- `get_improvement_metrics()`
