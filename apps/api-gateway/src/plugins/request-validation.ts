import type { z } from 'zod';
import { AppError } from '@docsearch/shared-core';

/**
 * Validates an untrusted HTTP request body (or query/params) against a Zod v4 schema.
 * Rejects malformed or oversized inputs with HTTP 400 and sanitized field-level issue details.
 */
export function parseWithSchema<T>(schema: z.ZodTypeAny, input: unknown, label = 'request payload'): T {
  const result = schema.safeParse(input ?? {});
  if (!result.success) {
    const details = result.error.issues.map((issue) => ({
      field: issue.path.join('.') || 'root',
      message: issue.message
    }));
    throw AppError.badRequest(`Invalid ${label}`, details);
  }
  return result.data as T;
}
