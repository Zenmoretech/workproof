import { prisma, withTenant } from '@workproof/db';
import { AI_FEATURES, AI_FEATURE_KEYS, AI_SERVICES, type AiFeature } from '@workproof/shared';
import {
  DEFAULT_MODEL,
  callModel,
  type AiService,
  type ModelCall,
  type ModelReply,
} from '../../adapters/ai/model';
import { recordActivity } from '../../common/events/activity';
import { AppError } from '../../common/errors/app-error';
import { logger } from '../../common/logger';
import type { AuthContext } from '../../types/express';
import { secretsFor } from '../integrations/integrations.service';

/**
 * F15 AI switches and guard rails (spec §16):
 * - each feature is off until the company switches it on (Settings > Integrations);
 * - features that call a model also need the company's own AI key connected;
 * - every call is logged (feature, provider, model, prompt version, tokens, outcome),
 *   never the content.
 */

type Ctx = { auth: AuthContext; requestId: string };

export interface ModelAccess {
  service: AiService;
  apiKey: string;
  model: string;
}

async function enabled(tenantId: string): Promise<AiFeature[]> {
  const t = await prisma.tenant.findUnique({
    where: { id: tenantId },
    select: { aiFeatures: true },
  });
  return (t?.aiFeatures ?? []).filter((f): f is AiFeature => f in AI_FEATURES);
}

async function modelAccess(tenantId: string): Promise<ModelAccess | null> {
  const conn = await secretsFor(tenantId, 'openai');
  if (!conn?.secrets.apiKey) return null;
  const service: AiService = (AI_SERVICES as readonly string[]).includes(
    conn.settings.aiService ?? '',
  )
    ? (conn.settings.aiService as AiService)
    : 'openai';
  return {
    service,
    apiKey: conn.secrets.apiKey,
    model: conn.settings.model?.trim() || DEFAULT_MODEL[service],
  };
}

export async function getSettings(auth: AuthContext) {
  const [features, access] = await Promise.all([
    enabled(auth.tenantId),
    modelAccess(auth.tenantId),
  ]);
  return {
    connected: !!access,
    service: access?.service ?? null,
    model: access?.model ?? null,
    features,
    catalogue: AI_FEATURE_KEYS.map((key) => ({ key, needsModel: AI_FEATURES[key].needsModel })),
  };
}

export async function updateSettings(ctx: Ctx, features: AiFeature[]) {
  const before = await enabled(ctx.auth.tenantId);
  const next = AI_FEATURE_KEYS.filter((k) => features.includes(k));
  await prisma.tenant.update({ where: { id: ctx.auth.tenantId }, data: { aiFeatures: next } });
  await withTenant(ctx.auth.tenantId, (tx) =>
    recordActivity(tx, {
      tenantId: ctx.auth.tenantId,
      actorId: ctx.auth.userId,
      requestId: ctx.requestId,
      entityType: 'tenant',
      entityId: ctx.auth.tenantId,
      action: 'ai_features.updated',
      before: { features: before },
      after: { features: next },
    }),
  );
  return getSettings(ctx.auth);
}

/** Throws unless the feature is on (and, if it needs one, a model is connected). */
export async function requireFeature(
  auth: AuthContext,
  feature: AiFeature,
): Promise<ModelAccess | null> {
  const [features, access] = await Promise.all([
    enabled(auth.tenantId),
    modelAccess(auth.tenantId),
  ]);
  if (!features.includes(feature)) {
    throw new AppError(
      'CONFLICT',
      'This AI feature is switched off for this company. An admin can switch it on in Settings > Integrations.',
    );
  }
  if (!AI_FEATURES[feature].needsModel) return null;
  if (!access) {
    throw new AppError(
      'CONFLICT',
      'AI is not switched on for this company. Connect an AI provider in Settings > Integrations.',
    );
  }
  return access;
}

export async function logAiRequest(
  auth: AuthContext,
  e: {
    feature: AiFeature;
    promptVersion: string;
    provider: string;
    model: string;
    inputTokens?: number;
    outputTokens?: number;
    outcome: string;
  },
) {
  await withTenant(auth.tenantId, (tx) =>
    tx.aiRequest.create({
      data: {
        tenantId: auth.tenantId,
        userId: auth.userId,
        feature: e.feature,
        provider: e.provider,
        model: e.model,
        promptVersion: e.promptVersion,
        inputTokens: e.inputTokens ?? 0,
        outputTokens: e.outputTokens ?? 0,
        outcome: e.outcome,
      },
    }),
  );
}

/** Calls the company's model, logs the call, and turns failures into a plain message. */
export async function runModel(
  auth: AuthContext,
  access: ModelAccess,
  feature: AiFeature,
  promptVersion: string,
  call: Omit<ModelCall, 'service' | 'apiKey' | 'model'>,
): Promise<ModelReply> {
  try {
    const reply = await callModel({ ...call, ...access });
    await logAiRequest(auth, {
      feature,
      promptVersion,
      provider: reply.provider,
      model: reply.model,
      inputTokens: reply.inputTokens,
      outputTokens: reply.outputTokens,
      outcome: 'ok',
    });
    return reply;
  } catch (err) {
    await logAiRequest(auth, {
      feature,
      promptVersion,
      provider: access.service,
      model: access.model,
      outcome: 'error',
    });
    logger.warn(
      { err: (err as Error).message, tenantId: auth.tenantId, feature },
      'AI call failed',
    );
    throw new AppError('INTERNAL_ERROR', 'The AI service did not answer. Try again later.');
  }
}

/** For a model answer we cannot use (not JSON, wrong shape). */
export function unusable(auth: AuthContext, feature: AiFeature) {
  logger.warn({ tenantId: auth.tenantId, feature }, 'AI answer could not be used');
  return new AppError(
    'INTERNAL_ERROR',
    'The AI answer could not be used. Try again or fill it in yourself.',
  );
}
