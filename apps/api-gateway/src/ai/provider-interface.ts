import { GoogleGenAI } from '@google/genai';
import type { z } from 'zod';
import { AppError, ErrorCode } from '@docsearch/shared-core';
import type { AiModelProvider } from './types.js';

/**
 * Official Google GenAI Provider (Gemini 2.5 Flash primary, Gemini 2.5 Pro escalation).
 */
export class GeminiModelProvider implements AiModelProvider {
  public readonly name = 'GOOGLE_GEMINI';
  public readonly version: string;
  private readonly client: GoogleGenAI;
  private readonly escalationModel: string;

  constructor(apiKey: string, model?: string, escalationModel?: string) {
    this.client = new GoogleGenAI({ apiKey });
    this.version = model || process.env['GEMINI_SCRIBE_MODEL'] || 'gemini-2.5-flash';
    this.escalationModel = escalationModel || process.env['GEMINI_ESCALATION_MODEL'] || 'gemini-2.5-pro';
  }

  private resolveModel(options?: Record<string, unknown>): string {
    return options?.['escalate'] === true ? this.escalationModel : this.version;
  }

  async generateCompletion(
    prompt: string,
    options?: Record<string, unknown>
  ): Promise<{ text: string; inputTokens: number; outputTokens: number }> {
    const model = this.resolveModel(options);
    const temperature = typeof options?.['temperature'] === 'number' ? options['temperature'] : 0.1;
    const response = await this.client.models.generateContent({
      model,
      contents: prompt,
      config: { temperature }
    });
    const text = response.text || '';
    const usage = response.usageMetadata;
    return {
      text,
      inputTokens: usage?.promptTokenCount ?? Math.ceil(prompt.length / 4),
      outputTokens: usage?.candidatesTokenCount ?? Math.ceil(text.length / 4)
    };
  }

  async generateStructured<T>(
    prompt: string,
    schema: z.ZodType<T>,
    options?: Record<string, unknown>
  ): Promise<{ data: T; inputTokens: number; outputTokens: number }> {
    const model = this.resolveModel(options);
    const temperature = typeof options?.['temperature'] === 'number' ? options['temperature'] : 0.1;
    const response = await this.client.models.generateContent({
      model,
      contents: prompt,
      config: {
        responseMimeType: 'application/json',
        temperature
      }
    });
    const rawText = response.text || '';
    if (!rawText) {
      throw new AppError({
        message: 'AI model returned an empty structured response.',
        code: ErrorCode.INTERNAL_SERVER_ERROR,
        statusCode: 502
      });
    }
    const parsedJson: unknown = JSON.parse(rawText);
    const validated = schema.parse(parsedJson);
    const usage = response.usageMetadata;
    return {
      data: validated,
      inputTokens: usage?.promptTokenCount ?? Math.ceil(prompt.length / 4),
      outputTokens: usage?.candidatesTokenCount ?? Math.ceil(rawText.length / 4)
    };
  }
}

/**
 * Fail-closed default provider when no live LLM key is configured.
 * Never returns canned clinical diagnoses such as Stage B Heart Failure.
 */
export class UnconfiguredModelProvider implements AiModelProvider {
  public readonly name = 'UNCONFIGURED';
  public readonly version = '0.0.0';

  async generateCompletion(): Promise<{ text: string; inputTokens: number; outputTokens: number }> {
    throw new AppError({
      message: 'Live AI model provider is not configured (set GEMINI_API_KEY). Canned clinical outputs are disabled.',
      code: ErrorCode.INTERNAL_SERVER_ERROR,
      statusCode: 503
    });
  }

  async generateStructured<T>(): Promise<{ data: T; inputTokens: number; outputTokens: number }> {
    throw new AppError({
      message: 'Live AI model provider is not configured (set GEMINI_API_KEY). Canned clinical outputs are disabled.',
      code: ErrorCode.INTERNAL_SERVER_ERROR,
      statusCode: 503
    });
  }
}

/**
 * Explicit Test/Dev Opt-In Reference Provider (NEVER active unless ALLOW_DEV_MOCK_AI=true in non-production).
 */
export class DeterministicMedicalReferenceProvider implements AiModelProvider {
  public readonly name = 'DEV_DETERMINISTIC_REFERENCE_ONLY';
  public readonly version = '1.0.0';

  async generateCompletion(
    prompt: string,
    _options?: Record<string, unknown>
  ): Promise<{ text: string; inputTokens: number; outputTokens: number }> {
    if (process.env['NODE_ENV'] === 'production' || process.env['ALLOW_DEV_MOCK_AI'] !== 'true') {
      throw new AppError({
        message: 'DeterministicMedicalReferenceProvider is restricted to explicit non-production tests (ALLOW_DEV_MOCK_AI=true).',
        code: ErrorCode.FORBIDDEN,
        statusCode: 503
      });
    }
    const inputTokens = Math.ceil(prompt.length / 4);
    const outputText = JSON.stringify({
      subjective: 'Synthetic test transcript input (non-clinical dev fixture).',
      objective: 'Test mode — no patient vitals verified.',
      assessment: 'Test mode — clinician review required.',
      plan: 'Test mode — no live prescription.'
    });
    return { text: outputText, inputTokens, outputTokens: Math.ceil(outputText.length / 4) };
  }

  async generateStructured<T>(
    prompt: string,
    schema: z.ZodType<T>,
    options?: Record<string, unknown>
  ): Promise<{ data: T; inputTokens: number; outputTokens: number }> {
    const raw = await this.generateCompletion(prompt, options);
    return {
      data: schema.parse(JSON.parse(raw.text)),
      inputTokens: raw.inputTokens,
      outputTokens: raw.outputTokens
    };
  }
}

export function resolveDefaultModelProvider(): AiModelProvider {
  const geminiKey = process.env['GEMINI_API_KEY']?.trim();
  if (geminiKey) {
    return new GeminiModelProvider(geminiKey);
  }
  if (process.env['NODE_ENV'] !== 'production' && process.env['ALLOW_DEV_MOCK_AI'] === 'true') {
    return new DeterministicMedicalReferenceProvider();
  }
  return new UnconfiguredModelProvider();
}

export const defaultModelProvider: AiModelProvider = resolveDefaultModelProvider();
