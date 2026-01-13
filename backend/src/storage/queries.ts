import { eq, and, sql, desc, isNull, or, lt } from 'drizzle-orm';
import type { DrizzleD1Database } from 'drizzle-orm/d1';
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import * as schema from './schema';

// ============================================================================
// 数据库类型
// ============================================================================

export type Database = DrizzleD1Database<typeof schema> | BetterSQLite3Database<typeof schema>;

// ============================================================================
// 路由解析结果
// ============================================================================

export interface ResolvedRoute {
  user: {
    id: number;
    dailyQuota: number;
    dailyUsed: number;
  };
  apiKey: {
    id: number;
  };
  config: {
    id: number;
    requestProcessors: string | null;
    responseProcessors: string | null;
  };
  configModel: {
    id: number;
    name: string;
    inputProtocol: string;
    outputProtocol: string;
    maxTokens: number | null;
    reasoningEffort: string | null;
    reasoningBudget: number | null;
    requestProcessors: string | null;
    responseProcessors: string | null;
  };
  channels: {
    id: number;
    name: string;
    inputProtocol: string;
    outputProtocol: string;
    apiBase: string;
    apiKey: string;
    channelModel: {
      id: number;
      modelName: string;
      inputPrice: number;
      outputPrice: number;
      cacheReadPrice: number;
      cacheWritePrice: number;
    };
    mappingPriority: number;
  }[];
}

// ============================================================================
// 查询函数
// ============================================================================

/**
 * 解析路由 - 一次 JOIN 查询获取所有信息
 */
export async function resolveRoute(
  db: Database,
  apiKeyStr: string,
  modelName: string
): Promise<ResolvedRoute | null> {
  const results = await db
    .select({
      // User
      userId: schema.users.id,
      dailyQuota: schema.users.dailyQuota,
      dailyUsed: schema.users.dailyUsed,
      // API Key
      apiKeyId: schema.apiKeys.id,
      // Config
      configId: schema.configs.id,
      configRequestProcessors: schema.configs.requestProcessors,
      configResponseProcessors: schema.configs.responseProcessors,
      // Config Model
      configModelId: schema.configModels.id,
      configModelName: schema.configModels.name,
      configModelInputProtocol: schema.configModels.inputProtocol,
      configModelOutputProtocol: schema.configModels.outputProtocol,
      configModelMaxTokens: schema.configModels.maxTokens,
      configModelReasoningEffort: schema.configModels.reasoningEffort,
      configModelReasoningBudget: schema.configModels.reasoningBudget,
      configModelRequestProcessors: schema.configModels.requestProcessors,
      configModelResponseProcessors: schema.configModels.responseProcessors,
      // Mapping
      mappingPriority: schema.modelChannelMappings.priority,
      // Channel Model
      channelModelId: schema.channelModels.id,
      channelModelName: schema.channelModels.modelName,
      channelModelInputPrice: schema.channelModels.inputPrice,
      channelModelOutputPrice: schema.channelModels.outputPrice,
      channelModelCacheReadPrice: schema.channelModels.cacheReadPrice,
      channelModelCacheWritePrice: schema.channelModels.cacheWritePrice,
      // Channel
      channelId: schema.channels.id,
      channelName: schema.channels.name,
      channelInputProtocol: schema.channels.inputProtocol,
      channelOutputProtocol: schema.channels.outputProtocol,
      channelApiBase: schema.channels.apiBase,
      channelApiKey: schema.channels.apiKey,
    })
    .from(schema.apiKeys)
    .innerJoin(schema.users, eq(schema.apiKeys.userId, schema.users.id))
    .innerJoin(schema.configs, eq(schema.apiKeys.configId, schema.configs.id))
    .innerJoin(schema.configModels, eq(schema.configModels.configId, schema.configs.id))
    .innerJoin(schema.modelChannelMappings, eq(schema.modelChannelMappings.configModelId, schema.configModels.id))
    .innerJoin(schema.channelModels, eq(schema.modelChannelMappings.channelModelId, schema.channelModels.id))
    .innerJoin(schema.channels, eq(schema.channelModels.channelId, schema.channels.id))
    .where(
      and(
        eq(schema.apiKeys.key, apiKeyStr),
        eq(schema.apiKeys.isEnabled, true),
        eq(schema.configModels.name, modelName),
        eq(schema.channelModels.isEnabled, true),
        eq(schema.channels.isEnabled, true),
        or(
          isNull(schema.channels.ownerId),           // 系统公共渠道（owner_id 为 null）
          eq(schema.channels.ownerId, schema.users.id), // 用户自己的渠道
          eq(schema.channels.isPublic, true)         // 其他用户公开的渠道
        )
      )
    )
    .orderBy(schema.modelChannelMappings.priority);

  if (results.length === 0) {
    return null;
  }

  const first = results[0];

  return {
    user: {
      id: first.userId,
      dailyQuota: first.dailyQuota ?? 0,
      dailyUsed: first.dailyUsed ?? 0,
    },
    apiKey: {
      id: first.apiKeyId,
    },
    config: {
      id: first.configId,
      requestProcessors: first.configRequestProcessors,
      responseProcessors: first.configResponseProcessors,
    },
    configModel: {
      id: first.configModelId,
      name: first.configModelName,
      inputProtocol: first.configModelInputProtocol,
      outputProtocol: first.configModelOutputProtocol,
      maxTokens: first.configModelMaxTokens,
      reasoningEffort: first.configModelReasoningEffort,
      reasoningBudget: first.configModelReasoningBudget,
      requestProcessors: first.configModelRequestProcessors,
      responseProcessors: first.configModelResponseProcessors,
    },
    channels: results.map((r) => ({
      id: r.channelId,
      name: r.channelName,
      inputProtocol: r.channelInputProtocol,
      outputProtocol: r.channelOutputProtocol,
      apiBase: r.channelApiBase,
      apiKey: r.channelApiKey,
      channelModel: {
        id: r.channelModelId,
        modelName: r.channelModelName,
        inputPrice: r.channelModelInputPrice ?? 0,
        outputPrice: r.channelModelOutputPrice ?? 0,
        cacheReadPrice: r.channelModelCacheReadPrice ?? 0,
        cacheWritePrice: r.channelModelCacheWritePrice ?? 0,
      },
      mappingPriority: r.mappingPriority ?? 0,
    })),
  };
}

/**
 * 扣费 + 记录日志 (batch 操作) - 保留兼容
 */
export async function deductAndLog(
  db: Database,
  data: {
    userId: number;
    apiKeyId: number;
    channelModelId: number;
    model: string;
    inputTokens: number;
    outputTokens: number;
    cacheReadTokens: number;
    cacheWriteTokens: number;
    cost: number;
    latencyMs: number;
    status: string;
    errorMessage?: string;
    requestBody?: string;
    responseBody?: string;
  }
): Promise<void> {
  // D1 不支持 Drizzle 的 transaction()，使用 batch 代替
  await db.batch([
    // 扣费
    db
      .update(schema.users)
      .set({
        dailyUsed: sql`${schema.users.dailyUsed} + ${data.cost}`,
      })
      .where(eq(schema.users.id, data.userId)),
    // 记录日志
    db.insert(schema.requestLogs).values({
      userId: data.userId,
      apiKeyId: data.apiKeyId,
      channelModelId: data.channelModelId,
      model: data.model,
      inputTokens: data.inputTokens,
      outputTokens: data.outputTokens,
      cacheReadTokens: data.cacheReadTokens,
      cacheWriteTokens: data.cacheWriteTokens,
      cost: data.cost,
      latencyMs: data.latencyMs,
      status: data.status,
      errorMessage: data.errorMessage,
      requestBody: data.requestBody,
      responseBody: data.responseBody,
    }),
  ]);
}

/**
 * 插入完整日志 (batch 操作)
 */
export async function insertLog(
  db: Database,
  data: {
    userId: number;
    apiKeyId: number;
    channelId: number;
    channelModelId: number;
    channelName: string;
    model: string;
    isStream: boolean;
    inputTokens: number;
    outputTokens: number;
    cacheReadTokens: number;
    cacheWriteTokens: number;
    cost: number;
    latencyMs: number;
    ttfbMs?: number;
    originalRequestHeaders?: string;
    originalRequestBody?: string;
    originalResponseHeaders?: string;
    originalResponseBody?: string;
    convertedRequestHeaders?: string;
    convertedRequestBody?: string;
    convertedResponseHeaders?: string;
    convertedResponseBody?: string;
    status: string;
    errorMessage?: string;
  }
): Promise<void> {
  // D1 不支持 Drizzle 的 transaction()，使用 batch 代替
  await db.batch([
    // 扣费
    db
      .update(schema.users)
      .set({
        dailyUsed: sql`${schema.users.dailyUsed} + ${data.cost}`,
      })
      .where(eq(schema.users.id, data.userId)),
    // 记录日志
    db.insert(schema.requestLogs).values({
      userId: data.userId,
      apiKeyId: data.apiKeyId,
      channelId: data.channelId,
      channelModelId: data.channelModelId,
      channelName: data.channelName,
      model: data.model,
      isStream: data.isStream,
      inputTokens: data.inputTokens,
      outputTokens: data.outputTokens,
      cacheReadTokens: data.cacheReadTokens,
      cacheWriteTokens: data.cacheWriteTokens,
      cost: data.cost,
      latencyMs: data.latencyMs,
      ttfbMs: data.ttfbMs,
      originalRequestHeaders: data.originalRequestHeaders,
      originalRequestBody: data.originalRequestBody,
      originalResponseHeaders: data.originalResponseHeaders,
      originalResponseBody: data.originalResponseBody,
      convertedRequestHeaders: data.convertedRequestHeaders,
      convertedRequestBody: data.convertedRequestBody,
      convertedResponseHeaders: data.convertedResponseHeaders,
      convertedResponseBody: data.convertedResponseBody,
      status: data.status,
      errorMessage: data.errorMessage,
    }),
  ]);
}

/**
 * 重置每日配额
 */
export async function resetDailyQuota(db: Database): Promise<void> {
  await db.update(schema.users).set({ dailyUsed: 0 });
}

/**
 * 获取或创建用户
 */
export async function getOrCreateUser(
  db: Database,
  oidcSub: string,
  email?: string,
  name?: string
): Promise<schema.User> {
  const existing = await db
    .select()
    .from(schema.users)
    .where(eq(schema.users.oidcSub, oidcSub))
    .limit(1);

  if (existing.length > 0) {
    return existing[0];
  }

  // 检查是否是第一个用户（自动成为管理员）
  const userCount = await db
    .select({ count: sql<number>`count(*)` })
    .from(schema.users);
  const isFirstUser = (userCount[0]?.count ?? 0) === 0;

  const [newUser] = await db
    .insert(schema.users)
    .values({
      oidcSub,
      email,
      name,
      isAdmin: isFirstUser,
      dailyQuota: isFirstUser ? 100 : 0, // 首个用户给 $100 配额
    })
    .returning();

  return newUser;
}

/**
 * 获取用户信息
 */
export async function getUserById(db: Database, id: number): Promise<schema.User | null> {
  const result = await db
    .select()
    .from(schema.users)
    .where(eq(schema.users.id, id))
    .limit(1);
  return result[0] ?? null;
}

/**
 * 获取用户的配置列表（包含模型数量）
 */
export async function getUserConfigs(db: Database, userId: number): Promise<(schema.Config & { modelCount: number })[]> {
  const configs = await db
    .select()
    .from(schema.configs)
    .where(eq(schema.configs.ownerId, userId))
    .orderBy(desc(schema.configs.createdAt));

  // 获取每个配置的模型数量
  const configsWithCount = await Promise.all(
    configs.map(async (config) => {
      const models = await db
        .select({ count: sql<number>`count(*)` })
        .from(schema.configModels)
        .where(eq(schema.configModels.configId, config.id));
      return {
        ...config,
        modelCount: models[0]?.count ?? 0,
      };
    })
  );

  return configsWithCount;
}

/**
 * 获取公开配置列表
 */
export async function getPublicConfigs(db: Database): Promise<(schema.Config & { ownerName: string | null })[]> {
  const results = await db
    .select({
      config: schema.configs,
      ownerName: schema.users.name,
    })
    .from(schema.configs)
    .innerJoin(schema.users, eq(schema.configs.ownerId, schema.users.id))
    .where(eq(schema.configs.isPublic, true))
    .orderBy(desc(schema.configs.createdAt));

  return results.map((r) => ({
    ...r.config,
    ownerName: r.ownerName,
  }));
}

/**
 * 获取用户的 API Keys
 */
export async function getUserApiKeys(db: Database, userId: number): Promise<(schema.ApiKey & { configName: string | null })[]> {
  const results = await db
    .select({
      apiKey: schema.apiKeys,
      configName: schema.configs.name,
    })
    .from(schema.apiKeys)
    .leftJoin(schema.configs, eq(schema.apiKeys.configId, schema.configs.id))
    .where(eq(schema.apiKeys.userId, userId))
    .orderBy(desc(schema.apiKeys.createdAt));

  return results.map((r) => ({
    ...r.apiKey,
    configName: r.configName,
  }));
}

/**
 * 获取用户的渠道列表（包括自己的渠道和其他用户公开的渠道）
 */
export async function getUserChannels(db: Database, userId: number): Promise<schema.Channel[]> {
  return db
    .select()
    .from(schema.channels)
    .where(
      or(
        eq(schema.channels.ownerId, userId), // 自己的渠道
        eq(schema.channels.isPublic, 1 as any)   // 其他用户公开的渠道（SQLite 存储为 0/1）
      )
    )
    .orderBy(schema.channels.name);
}

/**
 * 获取渠道的模型列表
 */
export async function getChannelModels(db: Database, channelId: number): Promise<schema.ChannelModel[]> {
  return db
    .select()
    .from(schema.channelModels)
    .where(eq(schema.channelModels.channelId, channelId));
}

/**
 * 获取配置的模型列表
 */
export async function getConfigModels(db: Database, configId: number): Promise<schema.ConfigModel[]> {
  return db
    .select()
    .from(schema.configModels)
    .where(eq(schema.configModels.configId, configId));
}

/**
 * 获取模型的渠道映射
 */
export async function getModelMappings(
  db: Database,
  configModelId: number
): Promise<(schema.ModelChannelMapping & { channelName: string; modelName: string })[]> {
  const results = await db
    .select({
      mapping: schema.modelChannelMappings,
      channelName: schema.channels.name,
      modelName: schema.channelModels.modelName,
    })
    .from(schema.modelChannelMappings)
    .innerJoin(schema.channelModels, eq(schema.modelChannelMappings.channelModelId, schema.channelModels.id))
    .innerJoin(schema.channels, eq(schema.channelModels.channelId, schema.channels.id))
    .where(eq(schema.modelChannelMappings.configModelId, configModelId))
    .orderBy(schema.modelChannelMappings.priority);

  return results.map((r) => ({
    ...r.mapping,
    channelName: r.channelName,
    modelName: r.modelName,
  }));
}

/**
 * 获取用户的请求日志
 */
export async function getUserLogs(
  db: Database,
  userId: number,
  limit = 100,
  offset = 0
): Promise<schema.RequestLog[]> {
  return db
    .select()
    .from(schema.requestLogs)
    .where(eq(schema.requestLogs.userId, userId))
    .orderBy(desc(schema.requestLogs.createdAt))
    .limit(limit)
    .offset(offset);
}

/**
 * 获取用户统计信息
 */
export async function getUserStats(
  db: Database,
  userId: number
): Promise<{
  totalRequests: number;
  totalTokens: number;
  totalCost: number;
}> {
  const result = await db
    .select({
      totalRequests: sql<number>`count(*)`,
      totalTokens: sql<number>`coalesce(sum(${schema.requestLogs.inputTokens} + ${schema.requestLogs.outputTokens}), 0)`,
      totalCost: sql<number>`coalesce(sum(${schema.requestLogs.cost}), 0)`,
    })
    .from(schema.requestLogs)
    .where(eq(schema.requestLogs.userId, userId));

  return {
    totalRequests: result[0]?.totalRequests ?? 0,
    totalTokens: result[0]?.totalTokens ?? 0,
    totalCost: result[0]?.totalCost ?? 0,
  };
}

/**
 * 清理过期日志（保留最近 N 天的日志）
 */
export async function cleanupOldLogs(
  db: Database,
  retentionDays: number = 30
): Promise<number> {
  const cutoffTime = Date.now() - retentionDays * 24 * 60 * 60 * 1000;
  
  const result = await db
    .delete(schema.requestLogs)
    .where(lt(schema.requestLogs.createdAt, new Date(cutoffTime)));
  
  return result.rowsAffected ?? 0;
}

/**
 * 获取所有用户（管理员）
 */
export async function getAllUsers(db: Database): Promise<schema.User[]> {
  return db.select().from(schema.users).orderBy(desc(schema.users.createdAt));
}

/**
 * 更新用户配额（管理员）
 */
export async function updateUserQuota(
  db: Database,
  userId: number,
  dailyQuota: number
): Promise<void> {
  await db
    .update(schema.users)
    .set({ dailyQuota })
    .where(eq(schema.users.id, userId));
}

/**
 * 获取所有公共渠道（管理员）
 */
export async function getPublicChannels(db: Database): Promise<schema.Channel[]> {
  return db
    .select()
    .from(schema.channels)
    .where(isNull(schema.channels.ownerId))
    .orderBy(schema.channels.name);
}
