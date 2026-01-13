import { Hono } from 'hono';
import { eq, or, sql, desc } from 'drizzle-orm';
import type { Database } from '../../storage/queries';
import * as schema from '../../storage/schema';
import {
  getUserById,
  getUserConfigs,
  getUserApiKeys,
  getUserChannels,
  getUserLogs,
  getUserStats,
  getConfigModels,
  getModelMappings,
  getChannelModels,
} from '../../storage/queries';
import { verifySession, parseSessionCookie, type SessionPayload } from '../../auth/session';
import { AuthenticationError, AuthorizationError, NotFoundError } from '../../core/errors';

// ============================================================================
// 辅助函数
// ============================================================================

/**
 * 解析时间戳（D1 可能返回字符串、数字或 Date 对象）
 */
function parseTimestamp(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  
  // Date 对象
  if (value instanceof Date) {
    const time = value.getTime();
    return isNaN(time) ? null : time;
  }
  
  // 数字
  if (typeof value === 'number') {
    return isNaN(value) ? null : value;
  }
  
  // 字符串（D1 可能返回字符串格式的时间戳）
  if (typeof value === 'string') {
    const num = parseInt(value, 10);
    if (!isNaN(num)) return num;
    // 尝试解析为 ISO 日期字符串
    const date = new Date(value);
    const time = date.getTime();
    return isNaN(time) ? null : time;
  }
  
  // 其他类型，尝试转换
  const str = String(value);
  const num = parseInt(str, 10);
  return isNaN(num) ? null : num;
}

// ============================================================================
// 类型定义
// ============================================================================

interface AdminEnv {
  db: Database;
  jwtSecret: string;
}

// ============================================================================
// 认证中间件
// ============================================================================

async function authMiddleware(
  c: any,
  next: () => Promise<void>
): Promise<Response | void> {
  const db = c.get('db') as Database;
  const jwtSecret = c.get('jwtSecret') as string;

  // 从 Cookie 或 Authorization header 获取 token
  let token: string | null = null;

  const authHeader = c.req.header('Authorization');
  if (authHeader?.startsWith('Bearer ')) {
    token = authHeader.slice(7);
  } else {
    token = parseSessionCookie(c.req.header('Cookie'));
  }

  if (!token) {
    throw new AuthenticationError();
  }

  const session = await verifySession({ secret: jwtSecret }, token);
  if (!session) {
    throw new AuthenticationError('Invalid or expired session');
  }

  // 获取最新用户信息
  const user = await getUserById(db, session.userId);
  if (!user) {
    throw new AuthenticationError('User not found');
  }

  c.set('user', {
    id: user.id,
    email: user.email,
    name: user.name,
    isAdmin: user.isAdmin,
    dailyQuota: user.dailyQuota,
    dailyUsed: user.dailyUsed,
  });

  await next();
}

// ============================================================================
// 管理员中间件
// ============================================================================

async function adminMiddleware(
  c: any,
  next: () => Promise<void>
): Promise<Response | void> {
  const user = c.get('user');
  if (!user?.isAdmin) {
    throw new AuthorizationError('Admin access required');
  }
  await next();
}

// ============================================================================
// Admin Router
// ============================================================================

const admin = new Hono<{ Variables: { user: SessionPayload; db: Database; jwtSecret: string } }>();

// 应用认证中间件
admin.use('/*', authMiddleware);

// ============================================================================
// 用户信息
// ============================================================================

admin.get('/me', async (c) => {
  const user = c.get('user');
  return c.json(user);
});

// ============================================================================
// Dashboard 统计
// ============================================================================

admin.get('/dashboard', async (c) => {
  const db = c.get('db');
  const user = c.get('user');

  // 获取用户总体统计
  const stats = await getUserStats(db, user.id);
  
  // 获取按模型分组的统计（使用聚合查询，不会大量读取行）
  const modelStats = await db
    .select({
      model: schema.requestLogs.model,
      totalRequests: sql<number>`count(*)`,
      totalInputTokens: sql<number>`coalesce(sum(${schema.requestLogs.inputTokens}), 0)`,
      totalOutputTokens: sql<number>`coalesce(sum(${schema.requestLogs.outputTokens}), 0)`,
      totalCacheReadTokens: sql<number>`coalesce(sum(${schema.requestLogs.cacheReadTokens}), 0)`,
      totalCacheWriteTokens: sql<number>`coalesce(sum(${schema.requestLogs.cacheWriteTokens}), 0)`,
      totalCost: sql<number>`coalesce(sum(${schema.requestLogs.cost}), 0)`,
    })
    .from(schema.requestLogs)
    .where(eq(schema.requestLogs.userId, user.id))
    .groupBy(schema.requestLogs.model)
    .orderBy(desc(sql`sum(${schema.requestLogs.cost})`));

  // 获取最近请求（包含缓存信息）
  const recentLogs = await getUserLogs(db, user.id, 10);

  return c.json({
    dailyQuota: user.dailyQuota,
    dailyUsed: user.dailyUsed,
    totalRequests: stats.totalRequests,
    totalTokens: stats.totalTokens,
    totalCost: stats.totalCost,
    // 按模型统计
    modelStats: modelStats.map((m) => ({
      model: m.model,
      requests: m.totalRequests,
      inputTokens: m.totalInputTokens,
      outputTokens: m.totalOutputTokens,
      cacheReadTokens: m.totalCacheReadTokens,
      cacheWriteTokens: m.totalCacheWriteTokens,
      cost: m.totalCost,
    })),
    // 最近请求（包含缓存信息）
    recentRequests: recentLogs.map((log) => ({
      id: log.id,
      model: log.model,
      inputTokens: log.inputTokens,
      outputTokens: log.outputTokens,
      cacheReadTokens: log.cacheReadTokens || 0,
      cacheWriteTokens: log.cacheWriteTokens || 0,
      cost: log.cost,
      latencyMs: log.latencyMs,
      status: log.status,
      createdAt: log.createdAt instanceof Date ? log.createdAt.getTime() : log.createdAt,
    })),
  });
});

// ============================================================================
// 配置管理
// ============================================================================

admin.get('/configs', async (c) => {
  const db = c.get('db');
  const user = c.get('user');

  const configs = await getUserConfigs(db, user.id);
  return c.json(configs.map(config => ({
    ...config,
    // 解析 JSON 字符串
    requestProcessors: config.requestProcessors ? JSON.parse(config.requestProcessors) : [],
    responseProcessors: config.responseProcessors ? JSON.parse(config.responseProcessors) : [],
  })));
});

admin.get('/configs/:id', async (c) => {
  const db = c.get('db');
  const user = c.get('user');
  const configId = parseInt(c.req.param('id'));

  const configs = await db
    .select()
    .from(schema.configs)
    .where(eq(schema.configs.id, configId))
    .limit(1);

  if (configs.length === 0 || configs[0].ownerId !== user.id) {
    throw new NotFoundError('Config not found');
  }

  const config = configs[0];
  const models = await getConfigModels(db, configId);

  // 获取每个模型的映射
  const modelsWithMappings = await Promise.all(
    models.map(async (model) => {
      const mappings = await getModelMappings(db, model.id);
      return {
        ...model,
        // 解析 JSON 字符串
        requestProcessors: model.requestProcessors ? JSON.parse(model.requestProcessors) : [],
        responseProcessors: model.responseProcessors ? JSON.parse(model.responseProcessors) : [],
        mappings,
      };
    })
  );

  return c.json({
    ...config,
    // 解析 JSON 字符串
    requestProcessors: config.requestProcessors ? JSON.parse(config.requestProcessors) : [],
    responseProcessors: config.responseProcessors ? JSON.parse(config.responseProcessors) : [],
    models: modelsWithMappings,
  });
});

admin.post('/configs', async (c) => {
  const db = c.get('db');
  const user = c.get('user');
  const body = await c.req.json();

  const [config] = await db
    .insert(schema.configs)
    .values({
      ownerId: user.id,
      name: body.name,
      description: body.description,
      isPublic: body.isPublic || false,
      requestProcessors: body.requestProcessors ? JSON.stringify(body.requestProcessors) : null,
      responseProcessors: body.responseProcessors ? JSON.stringify(body.responseProcessors) : null,
    })
    .returning();

  return c.json(config, 201);
});

admin.put('/configs/:id', async (c) => {
  const db = c.get('db');
  const user = c.get('user');
  const configId = parseInt(c.req.param('id'));
  const body = await c.req.json();

  // 验证所有权
  const existing = await db
    .select()
    .from(schema.configs)
    .where(eq(schema.configs.id, configId))
    .limit(1);

  if (existing.length === 0 || existing[0].ownerId !== user.id) {
    throw new NotFoundError('Config not found');
  }

  const [config] = await db
    .update(schema.configs)
    .set({
      name: body.name,
      description: body.description,
      isPublic: body.isPublic,
      requestProcessors: body.requestProcessors ? JSON.stringify(body.requestProcessors) : null,
      responseProcessors: body.responseProcessors ? JSON.stringify(body.responseProcessors) : null,
    })
    .where(eq(schema.configs.id, configId))
    .returning();

  return c.json(config);
});

admin.delete('/configs/:id', async (c) => {
  const db = c.get('db');
  const user = c.get('user');
  const configId = parseInt(c.req.param('id'));

  // 验证所有权
  const existing = await db
    .select()
    .from(schema.configs)
    .where(eq(schema.configs.id, configId))
    .limit(1);

  if (existing.length === 0 || existing[0].ownerId !== user.id) {
    throw new NotFoundError('Config not found');
  }

  await db.delete(schema.configs).where(eq(schema.configs.id, configId));

  return c.json({ success: true });
});

// ============================================================================
// 配置模型管理
// ============================================================================

admin.post('/configs/:configId/models', async (c) => {
  const db = c.get('db');
  const user = c.get('user');
  const configId = parseInt(c.req.param('configId'));
  const body = await c.req.json();

  // 验证配置所有权
  const config = await db
    .select()
    .from(schema.configs)
    .where(eq(schema.configs.id, configId))
    .limit(1);

  if (config.length === 0 || config[0].ownerId !== user.id) {
    throw new NotFoundError('Config not found');
  }

  const [model] = await db
    .insert(schema.configModels)
    .values({
      configId,
      name: body.name,
      displayName: body.displayName,
      inputProtocol: body.inputProtocol || 'openai',
      outputProtocol: body.outputProtocol || 'openai',
      maxTokens: body.maxTokens,
      reasoningEffort: body.reasoningEffort,
      reasoningBudget: body.reasoningBudget,
      requestProcessors: body.requestProcessors ? JSON.stringify(body.requestProcessors) : null,
      responseProcessors: body.responseProcessors ? JSON.stringify(body.responseProcessors) : null,
    })
    .returning();

  return c.json(model, 201);
});

admin.put('/configs/:configId/models/:modelId', async (c) => {
  const db = c.get('db');
  const user = c.get('user');
  const configId = parseInt(c.req.param('configId'));
  const modelId = parseInt(c.req.param('modelId'));
  const body = await c.req.json();

  // 验证配置所有权
  const config = await db
    .select()
    .from(schema.configs)
    .where(eq(schema.configs.id, configId))
    .limit(1);

  if (config.length === 0 || config[0].ownerId !== user.id) {
    throw new NotFoundError('Config not found');
  }

  const [model] = await db
    .update(schema.configModels)
    .set({
      name: body.name,
      displayName: body.displayName,
      inputProtocol: body.inputProtocol,
      outputProtocol: body.outputProtocol,
      maxTokens: body.maxTokens,
      reasoningEffort: body.reasoningEffort,
      reasoningBudget: body.reasoningBudget,
      requestProcessors: body.requestProcessors ? JSON.stringify(body.requestProcessors) : null,
      responseProcessors: body.responseProcessors ? JSON.stringify(body.responseProcessors) : null,
    })
    .where(eq(schema.configModels.id, modelId))
    .returning();

  return c.json(model);
});

admin.delete('/configs/:configId/models/:modelId', async (c) => {
  const db = c.get('db');
  const user = c.get('user');
  const configId = parseInt(c.req.param('configId'));
  const modelId = parseInt(c.req.param('modelId'));

  // 验证配置所有权
  const config = await db
    .select()
    .from(schema.configs)
    .where(eq(schema.configs.id, configId))
    .limit(1);

  if (config.length === 0 || config[0].ownerId !== user.id) {
    throw new NotFoundError('Config not found');
  }

  await db.delete(schema.configModels).where(eq(schema.configModels.id, modelId));

  return c.json({ success: true });
});

// ============================================================================
// 模型渠道映射管理
// ============================================================================

admin.post('/configs/:configId/models/:modelId/mappings', async (c) => {
  const db = c.get('db');
  const user = c.get('user');
  const configId = parseInt(c.req.param('configId'));
  const modelId = parseInt(c.req.param('modelId'));
  const body = await c.req.json();

  // 验证配置所有权
  const config = await db
    .select()
    .from(schema.configs)
    .where(eq(schema.configs.id, configId))
    .limit(1);

  if (config.length === 0 || config[0].ownerId !== user.id) {
    throw new NotFoundError('Config not found');
  }

  const [mapping] = await db
    .insert(schema.modelChannelMappings)
    .values({
      configModelId: modelId,
      channelModelId: body.channelModelId,
      priority: body.priority || 0,
    })
    .returning();

  return c.json(mapping, 201);
});

// 批量更新映射优先级 (必须在 /mappings/:mappingId 之前定义)
admin.put('/mappings/batch-priority', async (c) => {
  const db = c.get('db');
  const body = await c.req.json();
  
  // body.mappings: [{ id: number, priority: number }]
  const updates = body.mappings as { id: number; priority: number }[];
  
  if (!updates || updates.length === 0) {
    return c.json({ success: true });
  }
  
  // 批量更新
  await db.batch(
    updates.map(item => 
      db.update(schema.modelChannelMappings)
        .set({ priority: item.priority })
        .where(eq(schema.modelChannelMappings.id, item.id))
    )
  );

  return c.json({ success: true });
});

admin.put('/mappings/:mappingId', async (c) => {
  const db = c.get('db');
  const mappingId = parseInt(c.req.param('mappingId'));
  const body = await c.req.json();

  const [mapping] = await db
    .update(schema.modelChannelMappings)
    .set({
      priority: body.priority,
    })
    .where(eq(schema.modelChannelMappings.id, mappingId))
    .returning();

  return c.json(mapping);
});

admin.delete('/mappings/:mappingId', async (c) => {
  const db = c.get('db');
  const mappingId = parseInt(c.req.param('mappingId'));

  await db.delete(schema.modelChannelMappings).where(eq(schema.modelChannelMappings.id, mappingId));

  return c.json({ success: true });
});

// ============================================================================
// 渠道管理
// ============================================================================

admin.get('/channels', async (c) => {
  const db = c.get('db');
  const user = c.get('user');

  const channels = await getUserChannels(db, user.id);

  // 获取每个渠道的模型，并根据所有权决定是否隐藏 API Key
  const channelsWithModels = await Promise.all(
    channels.map(async (channel) => {
      const models = await getChannelModels(db, channel.id);
      const isOwner = channel.ownerId === user.id;
      return {
        ...channel,
        // 非所有者隐藏 API Key
        apiKey: isOwner ? channel.apiKey : '********',
        isOwner,
        models,
      };
    })
  );

  return c.json(channelsWithModels);
});

admin.post('/channels', async (c) => {
  const db = c.get('db');
  const user = c.get('user');
  const body = await c.req.json();

  const [channel] = await db
    .insert(schema.channels)
    .values({
      ownerId: user.id,
      name: body.name,
      inputProtocol: body.inputProtocol,
      outputProtocol: body.outputProtocol,
      apiBase: body.apiBase,
      apiKey: body.apiKey,
      isEnabled: body.isEnabled ?? true,
      isPublic: false, // 新建渠道默认私有
    })
    .returning();

  return c.json(channel, 201);
});

admin.put('/channels/:id', async (c) => {
  const db = c.get('db');
  const user = c.get('user');
  const channelId = parseInt(c.req.param('id'));
  const body = await c.req.json();

  // 验证所有权（只有所有者可以编辑）
  const existing = await db
    .select()
    .from(schema.channels)
    .where(eq(schema.channels.id, channelId))
    .limit(1);

  if (existing.length === 0 || existing[0].ownerId !== user.id) {
    throw new NotFoundError('Channel not found or not owned by you');
  }

  const [channel] = await db
    .update(schema.channels)
    .set({
      name: body.name,
      inputProtocol: body.inputProtocol,
      outputProtocol: body.outputProtocol,
      apiBase: body.apiBase,
      apiKey: body.apiKey,
      isEnabled: body.isEnabled,
      isPublic: body.isPublic ?? false,
    })
    .where(eq(schema.channels.id, channelId))
    .returning();

  return c.json(channel);
});

admin.delete('/channels/:id', async (c) => {
  const db = c.get('db');
  const user = c.get('user');
  const channelId = parseInt(c.req.param('id'));

  // 验证所有权（只能删除自己的私有渠道）
  const existing = await db
    .select()
    .from(schema.channels)
    .where(eq(schema.channels.id, channelId))
    .limit(1);

  if (existing.length === 0 || existing[0].ownerId !== user.id) {
    throw new NotFoundError('Channel not found or cannot delete public channel');
  }

  await db.delete(schema.channels).where(eq(schema.channels.id, channelId));

  return c.json({ success: true });
});

// ============================================================================
// 渠道模型管理
// ============================================================================

admin.post('/channels/:channelId/models', async (c) => {
  const db = c.get('db');
  const user = c.get('user');
  const channelId = parseInt(c.req.param('channelId'));
  const body = await c.req.json();

  // 验证渠道所有权
  const channel = await db
    .select()
    .from(schema.channels)
    .where(eq(schema.channels.id, channelId))
    .limit(1);

  if (channel.length === 0 || (channel[0].ownerId !== null && channel[0].ownerId !== user.id)) {
    throw new NotFoundError('Channel not found');
  }

  const [model] = await db
    .insert(schema.channelModels)
    .values({
      channelId,
      modelName: body.modelName,
      inputPrice: body.inputPrice || 0,
      outputPrice: body.outputPrice || 0,
      cacheReadPrice: body.cacheReadPrice || 0,
      cacheWritePrice: body.cacheWritePrice || 0,
      isEnabled: body.isEnabled ?? true,
    })
    .returning();

  return c.json(model, 201);
});

admin.put('/channels/:channelId/models/:modelId', async (c) => {
  const db = c.get('db');
  const modelId = parseInt(c.req.param('modelId'));
  const body = await c.req.json();

  const [model] = await db
    .update(schema.channelModels)
    .set({
      modelName: body.modelName,
      inputPrice: body.inputPrice,
      outputPrice: body.outputPrice,
      cacheReadPrice: body.cacheReadPrice,
      cacheWritePrice: body.cacheWritePrice,
      isEnabled: body.isEnabled,
    })
    .where(eq(schema.channelModels.id, modelId))
    .returning();

  return c.json(model);
});

admin.delete('/channels/:channelId/models/:modelId', async (c) => {
  const db = c.get('db');
  const user = c.get('user');
  const channelId = parseInt(c.req.param('channelId'));
  const modelId = parseInt(c.req.param('modelId'));

  // 验证渠道所有权
  const channel = await db
    .select()
    .from(schema.channels)
    .where(eq(schema.channels.id, channelId))
    .limit(1);

  if (channel.length === 0 || (channel[0].ownerId !== null && channel[0].ownerId !== user.id)) {
    throw new NotFoundError('Channel not found');
  }

  // 删除模型（modelChannelMappings 会级联删除）
  await db.delete(schema.channelModels).where(eq(schema.channelModels.id, modelId));

  return c.json({ success: true });
});

// ============================================================================
// API Key 管理
// ============================================================================

admin.get('/api-keys', async (c) => {
  const db = c.get('db');
  const user = c.get('user');

  const apiKeys = await getUserApiKeys(db, user.id);
  return c.json(apiKeys);
});

admin.post('/api-keys', async (c) => {
  const db = c.get('db');
  const user = c.get('user');
  const body = await c.req.json();

  // 生成随机 API Key
  const keyBytes = new Uint8Array(32);
  crypto.getRandomValues(keyBytes);
  const key = 'sk-' + Array.from(keyBytes, (b) => b.toString(16).padStart(2, '0')).join('');

  const [apiKey] = await db
    .insert(schema.apiKeys)
    .values({
      userId: user.id,
      key,
      name: body.name,
      configId: body.configId,
      isEnabled: true,
    })
    .returning();

  return c.json(apiKey, 201);
});

admin.put('/api-keys/:id', async (c) => {
  const db = c.get('db');
  const user = c.get('user');
  const apiKeyId = parseInt(c.req.param('id'));
  const body = await c.req.json();

  // 验证所有权
  const existing = await db
    .select()
    .from(schema.apiKeys)
    .where(eq(schema.apiKeys.id, apiKeyId))
    .limit(1);

  if (existing.length === 0 || existing[0].userId !== user.id) {
    throw new NotFoundError('API Key not found');
  }

  const [apiKey] = await db
    .update(schema.apiKeys)
    .set({
      name: body.name,
      configId: body.configId,
      isEnabled: body.isEnabled,
    })
    .where(eq(schema.apiKeys.id, apiKeyId))
    .returning();

  return c.json(apiKey);
});

admin.delete('/api-keys/:id', async (c) => {
  const db = c.get('db');
  const user = c.get('user');
  const apiKeyId = parseInt(c.req.param('id'));

  // 验证所有权
  const existing = await db
    .select()
    .from(schema.apiKeys)
    .where(eq(schema.apiKeys.id, apiKeyId))
    .limit(1);

  if (existing.length === 0 || existing[0].userId !== user.id) {
    throw new NotFoundError('API Key not found');
  }

  await db.delete(schema.apiKeys).where(eq(schema.apiKeys.id, apiKeyId));

  return c.json({ success: true });
});

// ============================================================================
// 请求日志
// ============================================================================

admin.get('/logs', async (c) => {
  const db = c.get('db');
  const user = c.get('user');
  const limit = parseInt(c.req.query('limit') || '100');
  const offset = parseInt(c.req.query('offset') || '0');

  const logs = await getUserLogs(db, user.id, limit, offset);
  return c.json(logs.map(log => ({
    ...log,
    createdAt: log.createdAt instanceof Date ? log.createdAt.getTime() : log.createdAt,
  })));
});

// ============================================================================
// 管理员路由
// ============================================================================

// 获取所有用户
admin.get('/users', adminMiddleware, async (c) => {
  const db = c.get('db');

  const users = await db.select().from(schema.users);
  return c.json(users);
});

// 更新用户配额
admin.put('/users/:id/quota', adminMiddleware, async (c) => {
  const db = c.get('db');
  const userId = parseInt(c.req.param('id'));
  const body = await c.req.json();

  const [user] = await db
    .update(schema.users)
    .set({ dailyQuota: body.dailyQuota })
    .where(eq(schema.users.id, userId))
    .returning();

  return c.json(user);
});

// 设置/取消管理员
admin.put('/users/:id/admin', adminMiddleware, async (c) => {
  const db = c.get('db');
  const userId = parseInt(c.req.param('id'));
  const body = await c.req.json();

  const [user] = await db
    .update(schema.users)
    .set({ isAdmin: body.isAdmin })
    .where(eq(schema.users.id, userId))
    .returning();

  return c.json(user);
});

// 获取公共渠道（所有公开的渠道）
admin.get('/public-channels', adminMiddleware, async (c) => {
  const db = c.get('db');

  // 获取所有公开渠道：管理员创建的（ownerId = null）或用户公开的（isPublic = true）
  const channels = await db
    .select()
    .from(schema.channels)
    .where(
      or(
        eq(schema.channels.ownerId, null as any),
        eq(schema.channels.isPublic, 1 as any)
      )
    );

  const channelsWithModels = await Promise.all(
    channels.map(async (channel) => {
      const models = await getChannelModels(db, channel.id);
      return { ...channel, models };
    })
  );

  return c.json(channelsWithModels);
});

// 创建公共渠道（管理员）
admin.post('/public-channels', adminMiddleware, async (c) => {
  const db = c.get('db');
  const body = await c.req.json();

  const [channel] = await db
    .insert(schema.channels)
    .values({
      ownerId: null, // 公共渠道
      name: body.name,
      inputProtocol: body.inputProtocol,
      outputProtocol: body.outputProtocol,
      apiBase: body.apiBase,
      apiKey: body.apiKey,
      isEnabled: body.isEnabled ?? true,
    })
    .returning();

  return c.json(channel, 201);
});

export { admin };
