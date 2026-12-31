import { z } from 'zod';

export const RequestContextSchema = z.object({
  requestId: z.string().guid(),
  tenantId: z.string().guid().optional(),
  branchId: z.string().guid().optional(),
  actorId: z.string().guid().optional(),
  actorEmail: z.string().email().optional(),
  actorRoles: z.array(z.string()).default([]),
  ipAddress: z.string().optional(),
  userAgent: z.string().optional()
});

export type RequestContext = z.infer<typeof RequestContextSchema>;

export const AuditContextSchema = z.object({
  action: z.string(),
  resourceType: z.string(),
  resourceId: z.string().optional(),
  tenantId: z.string().guid().optional(),
  branchId: z.string().guid().optional(),
  actorId: z.string().guid(),
  timestamp: z.string().datetime(),
  ipAddress: z.string().optional(),
  metadata: z.record(z.string(), z.unknown()).optional()
});

export type AuditContext = z.infer<typeof AuditContextSchema>;
