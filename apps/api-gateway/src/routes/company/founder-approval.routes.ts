import { type FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { founderApprovalService } from '../../services/company/FounderApprovalService.js';
import { authenticate } from '../../plugins/auth-guard.js';
import { AppError, ErrorCode } from '@docsearch/shared-core';

const SubmitApprovalSchema = z.object({
  entityType: z.string().trim().min(1).max(120),
  taskTitle: z.string().trim().min(1).max(240),
  payloadData: z.record(z.string(), z.unknown()),
  submitterName: z.string().trim().max(160).optional()
});

const RemarksSchema = z.object({
  remarks: z.string().trim().max(1000).optional()
}).optional();

export const founderApprovalRoutes: FastifyPluginAsync = async (fastify) => {
  const founderAdminGuard = async (request: any) => {
    if (!request.session) {
      throw AppError.unauthorized('Authentication required: Valid Founder session token missing.');
    }
    const session = request.session;
    const isFounder = Boolean(
      session?.isSuperAdmin ||
      session?.roles?.some((r: string) => ['SUPER_ADMIN', 'SUPER_ADMIN_FOUNDER', 'FOUNDER'].includes(r)) ||
      session?.actorEmail === 'founder@docsearch.health' ||
      session?.actorEmail === 'meraj@docsearch.health'
    );
    if (!isFounder) {
      throw AppError.forbidden('Access Denied: Only Founder MERAJ SHARIF has the authority to approve or reject requests.');
    }
  };

  // Handler 1: List approval requests
  const handleGetApprovals = async (request: any) => {
    const query = request.query as { status?: string };
    if (!request.session) {
      throw AppError.unauthorized('Authentication required: Valid session token missing.');
    }
    const data = await founderApprovalService.getApprovals(request.session, query?.status);
    return { success: true, data };
  };

  // Handler 2: Submit any form for Founder approval
  const handleSubmitForm = async (request: any, reply: any) => {
    if (!request.session) {
      throw AppError.unauthorized('Authentication required to submit for Founder approval.');
    }

    const parsed = SubmitApprovalSchema.safeParse(request.body || {});
    if (!parsed.success) {
      throw new AppError({
        message: 'Invalid approval submission payload.',
        code: ErrorCode.VALIDATION_ERROR,
        statusCode: 400
      });
    }

    const approvalInput: {
      entityType: string;
      taskTitle: string;
      payloadData: Record<string, unknown>;
      submitterName?: string;
    } = {
      entityType: parsed.data.entityType,
      taskTitle: parsed.data.taskTitle,
      payloadData: parsed.data.payloadData,
      ...(parsed.data.submitterName !== undefined ? { submitterName: parsed.data.submitterName } : {})
    };
    const result = await founderApprovalService.submitForm(approvalInput, request.session);
    reply.status(201);
    return { success: true, data: result };
  };

  // Handler 3: Founder approves request (Only Founder MERAJ SHARIF)
  const handleApprove = async (request: any) => {
    const { id } = request.params as { id: string };
    const parsed = RemarksSchema.safeParse(request.body);
    if (!parsed.success) {
      throw new AppError({ message: 'Invalid approval remarks.', code: ErrorCode.VALIDATION_ERROR, statusCode: 400 });
    }
    const result = await founderApprovalService.approveRequest(id, request.session, parsed.data?.remarks);
    return result;
  };

  // Handler 4: Founder rejects request (Only Founder MERAJ SHARIF)
  const handleReject = async (request: any) => {
    const { id } = request.params as { id: string };
    const parsed = RemarksSchema.safeParse(request.body);
    if (!parsed.success) {
      throw new AppError({ message: 'Invalid rejection remarks.', code: ErrorCode.VALIDATION_ERROR, statusCode: 400 });
    }
    const result = await founderApprovalService.rejectRequest(id, request.session, parsed.data?.remarks || 'Rejected by Founder');
    return result;
  };

  // 1. Company platform routes
  fastify.get('/api/v1/company/approvals', { preHandler: [authenticate] }, handleGetApprovals);
  fastify.post('/api/v1/company/approvals/submit', { preHandler: [authenticate] }, handleSubmitForm);
  fastify.post('/api/v1/company/approvals/:id/approve', { preHandler: [authenticate, founderAdminGuard] }, handleApprove);
  fastify.post('/api/v1/company/approvals/:id/reject', { preHandler: [authenticate, founderAdminGuard] }, handleReject);

  // 2. Partner platform routes
  fastify.get('/api/v1/partner/approvals', { preHandler: [authenticate] }, handleGetApprovals);
  fastify.post('/api/v1/partner/approvals/submit', { preHandler: [authenticate] }, handleSubmitForm);
  fastify.post('/api/v1/partner/approvals/:id/approve', { preHandler: [authenticate, founderAdminGuard] }, handleApprove);
  fastify.post('/api/v1/partner/approvals/:id/reject', { preHandler: [authenticate, founderAdminGuard] }, handleReject);

  // 3. Universal cross-platform routes
  fastify.get('/api/v1/approvals', { preHandler: [authenticate] }, handleGetApprovals);
  fastify.post('/api/v1/approvals/submit', { preHandler: [authenticate] }, handleSubmitForm);
  fastify.post('/api/v1/approvals/:id/approve', { preHandler: [authenticate, founderAdminGuard] }, handleApprove);
  fastify.post('/api/v1/approvals/:id/reject', { preHandler: [authenticate, founderAdminGuard] }, handleReject);
};
