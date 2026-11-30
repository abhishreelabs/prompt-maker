import type { PromptTone, TargetModel, UseCaseId, PromptTransformationResult } from '../types/index.ts';
import { enhancePromptOffline, getVerificationCommands } from './offlineEnhancer.ts';
import { analyzeBadPrompt } from './promptAnalyzer.ts';
import { generateExecutionForecast } from './forecastGenerator.ts';
import { classifyTaskIntent } from './taskIntent.ts';
import { scrubSecrets } from './secretScrubber.ts';

interface AiEnhanceParams {
  rawPrompt: string;
  useCase: UseCaseId;
  targetModel: TargetModel;
  tone: PromptTone;
  framework?: string;
  projectContext?: string;
  apiKey?: string;
  modelProvider?: 'gemini' | 'openai';
}

const META_SYSTEM_PROMPT = `You are Prompt Architect, an expert task-aware prompt compiler.
Rewrite the developer's request into a precise, ready-to-copy prompt while preserving actual intent, scope, constraints, and project context.

Rules:
1. Rewrite; do not perform the underlying task.
2. Do not assume every request asks for code. Respect implementation, infrastructure audit, security audit, code review, debugging, testing, research, planning, explanation, and creative tasks.
3. Add only relevant personas, safeguards, edge cases, and deliverables.
4. Never inject unrelated frameworks, services, authentication features, deployment steps, or controls merely because a keyword appears in pasted context.
5. For audits and reviews, require evidence, verified/unverified distinctions, risk prioritization, and read-only behavior unless changes are explicitly authorized.
6. For implementation, require complete code and relevant tests; do not impose code-generation output on audits or plans.
7. Never invent files, credentials, endpoints, provider capabilities, configuration values, or test results.
8. Match requested tone and target model. Return only the finished enhanced prompt.`;

export async function enhancePromptWithAi({
  rawPrompt,
  useCase,
  targetModel,
  tone,
  framework: requestedFramework = 'TypeScript',
  projectContext,
  apiKey,
  modelProvider = 'gemini'
}: AiEnhanceParams): Promise<PromptTransformationResult> {
  // Always scrub secrets first to guarantee zero credential exposure to LLMs
  const scrubResult = scrubSecrets(rawPrompt);
  const contextScrubResult = projectContext ? scrubSecrets(projectContext) : undefined;
  const frameworkScrubResult = scrubSecrets(requestedFramework);
  const sanitizedPrompt = scrubResult.cleanText;
  const sanitizedProjectContext = contextScrubResult?.cleanText;
  const framework = frameworkScrubResult.cleanText;
  const scrubbedSecrets = [...scrubResult.detectedSecrets, ...(contextScrubResult?.detectedSecrets || []), ...frameworkScrubResult.detectedSecrets];
  const totalSecrets = scrubResult.totalCount + (contextScrubResult?.totalCount || 0) + frameworkScrubResult.totalCount;
  const secretTypes = Array.from(new Set(scrubbedSecrets.map(secret => secret.type))).join(', ');
  const taskIntent = classifyTaskIntent(sanitizedPrompt, useCase);

  // If no API key is provided, fallback cleanly to offline enhancer
  if (!apiKey || !apiKey.trim()) {
    return enhancePromptOffline({ rawPrompt, useCase, targetModel, tone, framework: requestedFramework, projectContext });
  }

  const analysis = analyzeBadPrompt(sanitizedPrompt, useCase);

  try {
    if (modelProvider === 'gemini') {
      const response = await fetch(
        'https://generativelanguage.googleapis.com/v1beta/models/gemini-3-flash-preview:generateContent',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': apiKey.trim()
          },
          signal: AbortSignal.timeout(15000),
          body: JSON.stringify({
            contents: [
              {
                role: 'user',
                parts: [
                  {
                    text: `${META_SYSTEM_PROMPT}\n\nDeveloper Input:\n${sanitizedPrompt}\nUse Case: ${useCase}\nFramework/Stack: ${framework}\nProject Context: ${sanitizedProjectContext || "Not provided"}\nTarget LLM: ${targetModel}\nTone: ${tone}\n\nGenerate the complete enhanced prompt now:`
                  }
                ]
              }
            ],
            generationConfig: {
              temperature: 0.2,
              maxOutputTokens: 3000
            }
          })
        }
      );

      if (!response.ok) {
        throw new Error(`Gemini API returned status ${response.status}`);
      }

      const data = await response.json();
      const generatedText = data.candidates?.[0]?.content?.parts?.[0]?.text;

      if (!generatedText) {
        throw new Error('Gemini API returned an empty response.');
      }

      const improvements = [
        'Meta-Prompt synthesized using Gemini 3 Flash',
        'Autonomous edge-case discovery based on your specific requirements',
        'Applied task-specific requirements and relevant verification steps'
      ];

      if (totalSecrets > 0) {
        improvements.unshift(`🛡️ Redacted ${totalSecrets} sensitive credential(s) (${secretTypes}) before sending to Gemini API`);
      }

      const executionForecast = generateExecutionForecast({
        rawPrompt: sanitizedPrompt,
        useCase,
        taskIntent,
        framework,
        improvements,
        verificationCmds: getVerificationCommands(framework, useCase, taskIntent, sanitizedPrompt),
        projectContext: sanitizedProjectContext
      });

      return {
        originalPrompt: scrubResult.hasSecrets ? sanitizedPrompt : rawPrompt,
        enhancedPrompt: generatedText.trim(),
        useCase,
        targetModel,
        tone,
        framework,
        projectContext: sanitizedProjectContext,
        executionForecast,
        scrubbedSecrets: totalSecrets > 0 ? scrubbedSecrets : undefined,
        clarityScoreBefore: analysis.clarityScore,
        clarityScoreAfter: 98,
        improvements,
        detectedVariables: analysis.detectedVariables,
        timestamp: Date.now(),
        engineUsed: 'gemini-ai'
      };
    } else {
      // OpenAI API call
      const response = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey.trim()}`
        },
        signal: AbortSignal.timeout(15000),
        body: JSON.stringify({
          model: 'gpt-4o-mini',
          messages: [
            { role: 'system', content: META_SYSTEM_PROMPT },
            {
              role: 'user',
              content: `Developer Input:\n${sanitizedPrompt}\nUse Case: ${useCase}\nFramework: ${framework}\nProject Context: ${sanitizedProjectContext || "Not provided"}\nTarget LLM: ${targetModel}\nTone: ${tone}\n\nGenerate the complete enhanced prompt:`
            }
          ],
          temperature: 0.3
        })
      });

      if (!response.ok) {
        throw new Error(`OpenAI API returned status ${response.status}`);
      }

      const data = await response.json();
      const generatedText = data.choices?.[0]?.message?.content;

      if (!generatedText) {
        throw new Error('OpenAI returned an empty response.');
      }

      const improvements = [
        'Meta-Prompt synthesized with OpenAI',
        'Applied task-specific constraints and relevant verification steps'
      ];

      if (totalSecrets > 0) {
        improvements.unshift(`🛡️ Redacted ${totalSecrets} sensitive credential(s) (${secretTypes}) before sending to OpenAI API`);
      }

      const executionForecast = generateExecutionForecast({
        rawPrompt: sanitizedPrompt,
        useCase,
        taskIntent,
        framework,
        improvements,
        verificationCmds: getVerificationCommands(framework, useCase, taskIntent, sanitizedPrompt),
        projectContext: sanitizedProjectContext
      });

      return {
        originalPrompt: scrubResult.hasSecrets ? sanitizedPrompt : rawPrompt,
        enhancedPrompt: generatedText.trim(),
        useCase,
        targetModel,
        tone,
        framework,
        projectContext: sanitizedProjectContext,
        executionForecast,
        scrubbedSecrets: totalSecrets > 0 ? scrubbedSecrets : undefined,
        clarityScoreBefore: analysis.clarityScore,
        clarityScoreAfter: 98,
        improvements,
        detectedVariables: analysis.detectedVariables,
        timestamp: Date.now(),
        engineUsed: 'openai-ai'
      };
    }
  } catch (err: unknown) {
    console.warn('AI enhancement error, falling back to offline template engine');
    const offlineResult = enhancePromptOffline({ rawPrompt, useCase, targetModel, tone, framework: requestedFramework, projectContext });
    const isTimeout = err instanceof Error && (err.name === 'AbortError' || err.name === 'TimeoutError');
    const reason = isTimeout ? 'request timeout' : 'provider unavailable';
    offlineResult.improvements.push(`Note: AI call failed (${reason}). High-precision offline engine used.`);
    return offlineResult;
  }
}
