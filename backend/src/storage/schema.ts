import { sqliteTable, text, integer, real, index, uniqueIndex } from 'drizzle-orm/sqlite-core';
import { sql } from 'drizzle-orm';

// ============================================================================
// 用户表
// ============================================================================

export const users = sqliteTable('users', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  oidcSub: text('oidc_sub').notNull().unique(),
  email: text('email'),
  name: text('name'),
  isAdmin: integer('is_admin', { mode: 'boolean' }).default(false),
  dailyQuota: real('daily_quota').default(0),
  dailyUsed: real('daily_used').default(0),
  createdAt: integer('created_at', { mode: 'timestamp_ms' }).default(sql`(unixepoch() * 1000)`),
}, (table) => ({
  oidcSubIdx: uniqueIndex('idx_users_oidc_sub').on(table.oidcSub),
}));

// ============================================================================
// 渠道表
// ============================================================================

export const channels = sqliteTable('channels', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  ownerId: integer('owner_id').references(() => users.id),
  name: text('name').notNull(),
  inputProtocol: text('input_protocol').notNull(),
  outputProtocol: text('output_protocol').notNull(),
  apiBase: text('api_base').notNull(),
  apiKey: text('api_key').notNull(),
  isEnabled: integer('is_enabled', { mode: 'boolean' }).default(true),
  isPublic: integer('is_public', { mode: 'boolean' }).default(false), // 是否公开给其他用户使用
  createdAt: integer('created_at', { mode: 'timestamp_ms' }).default(sql`(unixepoch() * 1000)`),
});

// ============================================================================
// 渠道模型表
// ============================================================================

export const channelModels = sqliteTable('channel_models', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  channelId: integer('channel_id').notNull().references(() => channels.id, { onDelete: 'cascade' }),
  modelName: text('model_name').notNull(),
  inputPrice: real('input_price').default(0),
  outputPrice: real('output_price').default(0),
  cacheReadPrice: real('cache_read_price').default(0),
  cacheWritePrice: real('cache_write_price').default(0),
  isEnabled: integer('is_enabled', { mode: 'boolean' }).default(true),
  createdAt: integer('created_at', { mode: 'timestamp_ms' }).default(sql`(unixepoch() * 1000)`),
}, (table) => ({
  channelIdIdx: index('idx_channel_models_channel_id').on(table.channelId),
  uniqueModel: uniqueIndex('idx_channel_models_unique').on(table.channelId, table.modelName),
}));

// ============================================================================
// 配置表
// ============================================================================

export const configs = sqliteTable('configs', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  ownerId: integer('owner_id').notNull().references(() => users.id),
  name: text('name').notNull(),
  description: text('description'),
  isPublic: integer('is_public', { mode: 'boolean' }).default(false),
  // Global Processors
  requestProcessors: text('request_processors'),
  responseProcessors: text('response_processors'),
  createdAt: integer('created_at', { mode: 'timestamp_ms' }).default(sql`(unixepoch() * 1000)`),
});

// ============================================================================
// 配置模型表（虚拟模型）
// ============================================================================

export const configModels = sqliteTable('config_models', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  configId: integer('config_id').notNull().references(() => configs.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  displayName: text('display_name'),
  // 输入输出协议
  inputProtocol: text('input_protocol').notNull(),
  outputProtocol: text('output_protocol').notNull(),
  // 模型参数
  maxTokens: integer('max_tokens'),
  reasoningEffort: text('reasoning_effort'),
  reasoningBudget: integer('reasoning_budget'),
  // 模型级 Processors
  requestProcessors: text('request_processors'),
  responseProcessors: text('response_processors'),
  createdAt: integer('created_at', { mode: 'timestamp_ms' }).default(sql`(unixepoch() * 1000)`),
}, (table) => ({
  configIdIdx: index('idx_config_models_config_id').on(table.configId),
  uniqueName: uniqueIndex('idx_config_models_unique').on(table.configId, table.name),
}));

// ============================================================================
// 模型渠道映射表
// ============================================================================

export const modelChannelMappings = sqliteTable('model_channel_mappings', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  configModelId: integer('config_model_id').notNull().references(() => configModels.id, { onDelete: 'cascade' }),
  channelModelId: integer('channel_model_id').notNull().references(() => channelModels.id, { onDelete: 'cascade' }),
  priority: integer('priority').default(0),
  createdAt: integer('created_at', { mode: 'timestamp_ms' }).default(sql`(unixepoch() * 1000)`),
}, (table) => ({
  uniqueMapping: uniqueIndex('idx_model_channel_mappings_unique').on(table.configModelId, table.channelModelId),
}));

// ============================================================================
// API Keys 表
// ============================================================================

export const apiKeys = sqliteTable('api_keys', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  userId: integer('user_id').notNull().references(() => users.id),
  key: text('key').notNull().unique(),
  name: text('name'),
  configId: integer('config_id').references(() => configs.id),
  isEnabled: integer('is_enabled', { mode: 'boolean' }).default(true),
  createdAt: integer('created_at', { mode: 'timestamp_ms' }).default(sql`(unixepoch() * 1000)`),
}, (table) => ({
  keyIdx: uniqueIndex('idx_api_keys_key').on(table.key),
}));

// ============================================================================
// 请求日志表
// ============================================================================

export const requestLogs = sqliteTable('request_logs', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  userId: integer('user_id').notNull(),
  apiKeyId: integer('api_key_id'),
  channelId: integer('channel_id'),
  channelModelId: integer('channel_model_id'),
  channelName: text('channel_name'),
  model: text('model'),
  isStream: integer('is_stream', { mode: 'boolean' }).default(false),
  
  // Token 统计
  inputTokens: integer('input_tokens').default(0),
  outputTokens: integer('output_tokens').default(0),
  cacheReadTokens: integer('cache_read_tokens').default(0),
  cacheWriteTokens: integer('cache_write_tokens').default(0),
  
  // 费用和延迟
  cost: real('cost').default(0),
  latencyMs: integer('latency_ms'),
  ttfbMs: integer('ttfb_ms'), // 首字节延迟
  
  // 原始请求/响应
  originalRequestHeaders: text('original_request_headers'),
  originalRequestBody: text('original_request_body'),
  originalResponseHeaders: text('original_response_headers'),
  originalResponseBody: text('original_response_body'),
  
  // 转换后请求/响应
  convertedRequestHeaders: text('converted_request_headers'),
  convertedRequestBody: text('converted_request_body'),
  convertedResponseHeaders: text('converted_response_headers'),
  convertedResponseBody: text('converted_response_body'),
  
  // 状态
  status: text('status'),
  errorMessage: text('error_message'),
  
  // 兼容旧字段
  requestBody: text('request_body'),
  responseBody: text('response_body'),
  
  createdAt: integer('created_at', { mode: 'timestamp_ms' }).default(sql`(unixepoch() * 1000)`),
}, (table) => ({
  userIdIdx: index('idx_request_logs_user_id').on(table.userId),
  createdAtIdx: index('idx_request_logs_created_at').on(table.createdAt),
}));

// ============================================================================
// 类型导出
// ============================================================================

export type User = typeof users.$inferSelect;
export type NewUser = typeof users.$inferInsert;

export type Channel = typeof channels.$inferSelect;
export type NewChannel = typeof channels.$inferInsert;

export type ChannelModel = typeof channelModels.$inferSelect;
export type NewChannelModel = typeof channelModels.$inferInsert;

export type Config = typeof configs.$inferSelect;
export type NewConfig = typeof configs.$inferInsert;

export type ConfigModel = typeof configModels.$inferSelect;
export type NewConfigModel = typeof configModels.$inferInsert;

export type ModelChannelMapping = typeof modelChannelMappings.$inferSelect;
export type NewModelChannelMapping = typeof modelChannelMappings.$inferInsert;

export type ApiKey = typeof apiKeys.$inferSelect;
export type NewApiKey = typeof apiKeys.$inferInsert;

export type RequestLog = typeof requestLogs.$inferSelect;
export type NewRequestLog = typeof requestLogs.$inferInsert;
