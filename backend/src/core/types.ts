// ============================================================================
// 统一消息格式
// ============================================================================

/** 消息角色 */
export type MessageRole = 'system' | 'user' | 'assistant' | 'tool' | 'developer';

/** 文本内容块 */
export interface TextContentBlock {
  type: 'text';
  text: string;
}

/** 图片内容块 */
export interface ImageContentBlock {
  type: 'image';
  source: {
    type: 'base64' | 'url';
    mediaType?: string;
    data?: string;
    url?: string;
  };
}

/** 工具调用内容块 */
export interface ToolUseContentBlock {
  type: 'tool_use';
  id: string;
  name: string;
  input: Record<string, unknown>;
}

/** 工具结果内容块 */
export interface ToolResultContentBlock {
  type: 'tool_result';
  toolUseId: string;
  content: string | ContentBlock[];
  isError?: boolean;
}

/** 思考内容块 */
export interface ThinkingContentBlock {
  type: 'thinking';
  thinking: string;
}

/** 内容块类型 */
export type ContentBlock =
  | TextContentBlock
  | ImageContentBlock
  | ToolUseContentBlock
  | ToolResultContentBlock
  | ThinkingContentBlock;

/** 统一消息格式 */
export interface UnifiedMessage {
  role: MessageRole;
  content: string | ContentBlock[];
  name?: string;
}

// ============================================================================
// 统一工具定义
// ============================================================================

/** JSON Schema 类型 */
export interface JsonSchema {
  type: string;
  properties?: Record<string, JsonSchema>;
  required?: string[];
  items?: JsonSchema;
  description?: string;
  enum?: unknown[];
  [key: string]: unknown;
}

/** 工具定义 */
export interface UnifiedTool {
  name: string;
  description?: string;
  inputSchema: JsonSchema;
}

/** 工具选择策略 */
export type ToolChoice = 'auto' | 'none' | 'required' | { type: 'tool'; name: string };

// ============================================================================
// 统一请求格式
// ============================================================================

/** 推理强度 */
export type ReasoningEffort = 'low' | 'medium' | 'high' | 'disabled';

/** 统一请求格式 */
export interface UnifiedRequest {
  /** 模型名称 */
  model: string;
  /** 消息列表 */
  messages: UnifiedMessage[];
  /** 是否流式 */
  stream?: boolean;
  /** 最大输出 token 数 */
  maxTokens?: number;
  /** 温度 */
  temperature?: number;
  /** Top P */
  topP?: number;
  /** 停止序列 */
  stopSequences?: string[];
  /** 工具列表 */
  tools?: UnifiedTool[];
  /** 工具选择策略 */
  toolChoice?: ToolChoice;
  /** 推理强度 (extended thinking) */
  reasoningEffort?: ReasoningEffort;
  /** 推理预算 (token 数) */
  reasoningBudget?: number;
  /** 系统提示词 (部分协议需要单独处理) */
  systemPrompt?: string;
  /** 缓存提示 (用于 Anthropic prompt caching) */
  cache_hints?: {
    /** 缓存 system prompt */
    system?: { type: 'ephemeral' };
    /** 缓存 tools */
    tools?: { type: 'ephemeral' };
    /** 缓存指定 user 消息（支持多条） */
    user_messages?: {
      /** 缓存倒数 N 条 user 消息 */
      count: number;
      cache: { type: 'ephemeral' };
    };
  };
  /** 原始请求体 (用于透传未知字段) */
  raw?: Record<string, unknown>;
}

// ============================================================================
// 统一响应格式
// ============================================================================

/** 停止原因 */
export type StopReason = 'end_turn' | 'max_tokens' | 'stop_sequence' | 'tool_use';

/** 使用量统计 */
export interface Usage {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens?: number;
  cacheWriteTokens?: number;
}

/** 统一响应格式 (非流式) */
export interface UnifiedResponse {
  /** 响应 ID */
  id: string;
  /** 模型名称 */
  model: string;
  /** 内容块列表 */
  content: ContentBlock[];
  /** 停止原因 */
  stopReason: StopReason;
  /** 使用量 */
  usage: Usage;
}

// ============================================================================
// 流式响应格式
// ============================================================================

/** 流式事件类型 */
export type StreamEventType =
  | 'message_start'
  | 'content_block_start'
  | 'content_block_delta'
  | 'content_block_stop'
  | 'message_delta'
  | 'message_stop';

/** 流式内容增量 */
export interface ContentDelta {
  type: 'text_delta' | 'thinking_delta' | 'tool_use_delta';
  text?: string;
  thinking?: string;
  partialJson?: string;
}

/** 流式响应块 */
export interface UnifiedStreamChunk {
  /** 事件类型 */
  type: StreamEventType;
  /** 响应 ID (message_start 时提供) */
  id?: string;
  /** 模型名称 (message_start 时提供) */
  model?: string;
  /** 内容块索引 */
  index?: number;
  /** 内容块 (content_block_start 时提供) */
  contentBlock?: ContentBlock;
  /** 内容增量 (content_block_delta 时提供) */
  delta?: ContentDelta;
  /** 停止原因 (message_delta 时提供) */
  stopReason?: StopReason;
  /** 使用量 (message_delta 或 message_stop 时提供) */
  usage?: Usage;
}

/** 流式上下文 (用于跨 chunk 维护状态) */
export interface StreamContext {
  /** 响应 ID */
  id?: string;
  /** 模型名称 */
  model?: string;
  /** 当前内容块索引 */
  currentIndex?: number;
  /** 当前内容块类型 */
  currentBlockType?: string;
  /** 累积的工具调用 JSON */
  toolCallJson?: string;
  /** 是否已发送 message_start */
  messageStarted?: boolean;
  /** 内容块计数 */
  blockCount?: number;
  /** 工具调用索引映射 (原始 index -> 重新映射的 index) */
  toolIndexMap?: Map<number, number>;
  /** 当前工具调用的 ID 映射 (重新映射的 index -> tool_call id) */
  toolIdMap?: Map<number, string>;
}

// ============================================================================
// 协议转换器接口
// ============================================================================

/** 协议转换器接口 */
export interface ProtocolConverter {
  /** 协议名称 */
  name: string;

  /** 请求转换 */
  request: {
    /** 原始请求 → 统一格式 */
    toUnified(req: unknown): UnifiedRequest;
    /** 统一格式 → 目标协议请求 */
    fromUnified(req: UnifiedRequest): unknown;
  };

  /** 流式响应转换 */
  streamResponse: {
    /** 原始流式块 → 统一格式 */
    toUnified(chunk: unknown): UnifiedStreamChunk | null;
    /** 统一格式 → 目标协议流式块 */
    fromUnified(chunk: UnifiedStreamChunk, ctx: StreamContext): unknown[];
  };

  /** 非流式响应转换 */
  nonStreamResponse: {
    /** 原始响应 → 统一格式 */
    toUnified(res: unknown): UnifiedResponse;
    /** 统一格式 → 目标协议响应 */
    fromUnified(res: UnifiedResponse): unknown;
  };

  /** 构建请求头 */
  buildHeaders(apiKey: string): Record<string, string>;
}

// ============================================================================
// 处理器接口
// ============================================================================

/** 处理器上下文 */
export interface ProcessorContext {
  /** 处理器私有状态 */
  state: Record<string, unknown>;
  /** 用户配置 */
  config: Record<string, unknown>;
}

/** 处理器接口 */
export interface Processor {
  /** 处理器名称 */
  name: string;
  /** 请求预处理 (处理统一格式) */
  processRequest?(request: UnifiedRequest, ctx: ProcessorContext): UnifiedRequest;
  /** 流式响应处理 (处理统一格式，返回统一格式数组) */
  processStream?(chunk: UnifiedStreamChunk, ctx: ProcessorContext): UnifiedStreamChunk[];
  /** 非流式响应处理 (处理统一格式，返回统一格式) */
  processNonStream?(response: UnifiedResponse, ctx: ProcessorContext): UnifiedResponse;
}

/** 处理器配置 */
export type ProcessorConfig = string | {
  name: string;
  config?: Record<string, unknown>;
};
