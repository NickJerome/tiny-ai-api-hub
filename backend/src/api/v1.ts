import { Hono } from 'hono';
import { proxyRequest } from '../proxy/handler';
import { resolveRoute } from '../storage/queries';
import type { Database } from '../storage/queries';
import { AuthenticationError, ModelNotFoundError } from '../core/errors';

const v1 = new Hono<{ Variables: { db: Database; executionCtx?: ExecutionContext; logFullRequest?: boolean } }>();

/**
 * 从请求中提取 API Key
 */
function extractApiKey(authHeader: string | undefined): string | null {
  if (!authHeader) return null;

  // Bearer token
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  if (match) return match[1];

  return null;
}

/**
 * 统一入口：/v1/*
 * 由 API Key 绑定的 config 决定输入/输出协议
 */
v1.all('/*', async (c) => {
  const db = c.get('db');
  const ctx = c.get('executionCtx');

  // 1. 提取 API Key
  const apiKey = extractApiKey(c.req.header('Authorization'));
  if (!apiKey) {
    throw new AuthenticationError('Missing API key');
  }

  // 2. 解析请求体
  let requestBody: Record<string, unknown>;
  try {
    requestBody = await c.req.json();
  } catch {
    return c.json({ error: { message: 'Invalid JSON body' } }, 400);
  }

  const modelName = requestBody.model as string;
  if (!modelName) {
    return c.json({ error: { message: 'Missing model field' } }, 400);
  }

  const isStream = requestBody.stream === true;

  // 3. 解析路由（一次 JOIN 查询）
  const route = await resolveRoute(db, apiKey, modelName);
  if (!route) {
    throw new ModelNotFoundError(modelName);
  }

  // 4. 检查配额
  if (route.user.dailyUsed >= route.user.dailyQuota) {
    return c.json({ error: { message: 'Daily quota exceeded' } }, 429);
  }

  // 5. 提取原始请求头
  const originalHeaders: Record<string, string> = {};
  c.req.raw.headers.forEach((value, key) => {
    originalHeaders[key] = value;
  });

  // 6. 代理请求（日志记录在 handler 内部完成）
  const logFullRequest = c.get('logFullRequest') ?? false;
  const result = await proxyRequest({
    route,
    requestBody,
    isStream,
    db,
    waitUntil: ctx && 'waitUntil' in ctx ? ctx.waitUntil.bind(ctx) : undefined,
    logFullRequest,
    originalHeaders,
  });

  if (!result.success) {
    return c.json(
      { error: { message: result.error?.message || 'Request failed' } },
      (result.error?.status || 500) as any
    );
  }

  return result.response!;
});

export { v1 };
