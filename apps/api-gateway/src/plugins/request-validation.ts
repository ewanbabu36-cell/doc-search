import { z } from 'zod';
import { AppError } from '@docsearch/shared-core';

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const MAX_OBJECT_KEYS = 250;
const MAX_NESTING_DEPTH = 12;

function hasUnsafeShape(value: unknown, depth = 0, seen = new WeakSet<object>()): string | null {
  if (depth > MAX_NESTING_DEPTH) {
    return `Payload nesting exceeds maximum allowed depth (${MAX_NESTING_DEPTH})`;
  }
  if (value === null || typeof value !== 'object') {
    return null;
  }
  if (seen.has(value as object)) {
    return 'Circular payload references are not permitted';
  }
  seen.add(value as object);

  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) {
      const err = hasUnsafeShape(value[i], depth + 1, seen);
      if (err) return err;
    }
    return null;
  }

  const keys = Object.keys(value as Record<string, unknown>);
  if (keys.length > MAX_OBJECT_KEYS) {
    return `Object exceeds maximum allowed key count (${MAX_OBJECT_KEYS})`;
  }
  for (const key of keys) {
    if (FORBIDDEN_KEYS.has(key)) {
      return `Forbidden object key "${key}" detected`;
    }
    const err = hasUnsafeShape((value as Record<string, unknown>)[key], depth + 1, seen);
    if (err) return err;
  }
  return null;
}

/**
 * Shared baseline Zod v4 guard for structured JSON object payloads:
 * - Rejects non-objects (arrays, strings, numbers, booleans) with HTTP 400
 * - Rejects prototype-pollution keys (__proto__, constructor, prototype)
 * - Caps object breadth (250 keys) and nesting depth (12 levels)
 */
export const SafeObjectBodySchema = z
  .object({})
  .passthrough()
  .superRefine((val, ctx) => {
    const issue = hasUnsafeShape(val);
    if (issue) {
      ctx.addIssue({
        code: 'custom',
        message: issue
      });
    }
  });

/**
 * Validates an untrusted HTTP request body (or query/params) against a Zod v4 schema.
 * Rejects malformed or oversized inputs with HTTP 400 and sanitized field-level issue details.
 */
export function parseWithSchema<T>(schema: z.ZodTypeAny, input: unknown, label = 'request payload'): T {
  const result = schema.safeParse(input === undefined ? {} : input);
  if (!result.success) {
    const details = result.error.issues.map((issue) => ({
      field: issue.path.join('.') || 'root',
      message: issue.message
    }));
    throw AppError.badRequest(`Invalid ${label}`, details);
  }
  return result.data as T;
}

/**
 * Validates a route mutation body as a safe bounded plain JSON object.
 * Inspects the raw input BEFORE Zod cloning so own `__proto__`, `constructor`,
 * and `prototype` keys are deterministically rejected with HTTP 400.
 */
export function parseSafeBody<T = Record<string, unknown>>(input: unknown, label = 'request body'): T {
  const rawVal = input === undefined ? {} : input;
  if (rawVal === null || typeof rawVal !== 'object' || Array.isArray(rawVal)) {
    throw AppError.badRequest(`Invalid ${label}`, [{ field: 'root', message: 'Expected a JSON object' }]);
  }
  const shapeError = hasUnsafeShape(rawVal);
  if (shapeError) {
    throw AppError.badRequest(`Invalid ${label}`, [{ field: 'root', message: shapeError }]);
  }
  return parseWithSchema<T>(SafeObjectBodySchema, rawVal, label);
}
