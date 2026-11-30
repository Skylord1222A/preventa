import { z } from 'zod';

export const riskDomainSchema = z.enum([
  'financial',
  'operational',
  'technology',
  'deadline',
]);

export const severityBandSchema = z.enum(['low', 'medium', 'high', 'critical']);

export const workflowStatusSchema = z.enum(['pending', 'approved', 'rejected']);

export const createInvoiceSchema = z.object({
  vendorName: z.string().trim().min(2).max(120),
  invoiceNumber: z.string().trim().min(2).max(64),
  amountCents: z.number().int().positive().max(1_000_000_000),
  currency: z.string().trim().length(3).transform((val) => val.toUpperCase()),
  issuedDate: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/, 'Must be YYYY-MM-DD'),
  dueDate: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/, 'Must be YYYY-MM-DD'),
  poReference: z.string().trim().min(1).max(64),
});

export const createTaskSchema = z.object({
  title: z.string().trim().min(3).max(160),
  owner: z.string().trim().min(2).max(100),
  workflowStage: z.enum(['queued', 'in_progress', 'review', 'blocked', 'completed']),
  slaDueAt: z.string().trim().min(10).max(40),
  requiresSignoff: z.boolean(),
  signedOffBy: z.string().trim().max(100).nullable().optional(),
  blockedReason: z.string().trim().max(240).nullable().optional(),
  priority: z.enum(['low', 'normal', 'high', 'urgent']),
});

export const createTechEventSchema = z.object({
  serviceName: z.string().trim().min(2).max(100),
  eventType: z.enum([
    'webhook_failure',
    'api_error',
    'latency_spike',
    'config_sync',
    'build_failure',
    'dependency_change',
    'heartbeat',
  ]),
  errorRatePct: z.number().min(0).max(100),
  latencyMs: z.number().int().min(0).max(300_000),
  httpStatus: z.number().int().min(100).max(599),
  lastConfigSyncAt: z.string().trim().min(10).max(40),
  endpoint: z.string().trim().min(1).max(200),
  summary: z.string().trim().min(3).max(300),
});

export const createDeadlineSchema = z.object({
  title: z.string().trim().min(3).max(160),
  domainRef: z.string().trim().min(2).max(100),
  category: z.enum(['deadline', 'commitment', 'contract_expiry']).default('deadline'),
  dueAt: z.string().trim().min(10).max(40),
  timezoneOffset: z.string().trim().min(2).max(20),
  reportedTimezone: z.string().trim().min(2).max(20),
  expectedAmount: z.number().finite().nullable().optional(),
  calculatedAmount: z.number().finite().nullable().optional(),
  unitLabel: z.string().trim().max(24).nullable().optional(),
  expectedUnit: z.string().trim().max(24).nullable().optional(),
});

export const approvalDecisionSchema = z.object({
  decision: z.enum(['approved', 'rejected']),
  reason: z.string().trim().min(3).max(300),
});

export const executeActionSchema = z.object({
  justification: z.string().trim().max(240).optional(),
});

export const findingsFilterSchema = z.object({
  domain: riskDomainSchema.optional(),
  severity: severityBandSchema.optional(),
  status: workflowStatusSchema.optional(),
  search: z.string().trim().max(120).optional(),
});

export const authClaimSchema = z.object({
  operatorName: z.string().trim().min(2).max(80),
  passcode: z.string().min(6).max(128),
});

export const authLoginSchema = z.object({
  operatorName: z.string().trim().min(2).max(80).optional(),
  passcode: z.string().min(1).max(128),
});
