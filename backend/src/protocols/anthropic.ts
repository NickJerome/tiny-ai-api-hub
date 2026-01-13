import type {
  ProtocolConverter,
  UnifiedRequest,
  UnifiedResponse,
  UnifiedStreamChunk,
  UnifiedMessage,
  ContentBlock,
  StreamContext,
  StopReason,
} from '../core/types';

// ============================================================================
// Anthropic 类型定义
// ============================================================================

interface AnthropicContentBlock {
  type: 'text' | 'image' | 'tool_use' | 'tool_result' | 'thinking';
  text?: string;
  thinking?: string;
  source?: {
    type: 'base64';
    media_type: string;
    data: string;
  };
  id?: string;
  name?: string;
  input?: Record<string, unknown>;
  tool_use_id?: string;
  content?: string | AnthropicContentBlock[];
  is_error?: boolean;
  cache_control?: { type: 'ephemeral' };
}

interface AnthropicMessage {
  role: 'user' | 'assistant';
  content: string | AnthropicContentBlock[];
}

interface AnthropicTool {
  name: string;
  description?: string;
  input_schema: Record<string, unknown>;
}

interface AnthropicRequest {
  model: string;
  messages: AnthropicMessage[];
  system?: string | { type: 'text'; text: string; cache_control?: { type: 'ephemeral' } }[];
  max_tokens: number;
  stream?: boolean;
  temperature?: number;
  top_p?: number;
  stop_sequences?: string[];
  tools?: AnthropicTool[];
  tool_choice?: { type: 'auto' | 'any' | 'tool'; name?: string };
  thinking?: { type: 'enabled'; budget_tokens: number };
}

interface AnthropicResponse {
  id: string;
  model: string;
  type: 'message';
  role: 'assistant';
  content: AnthropicContentBlock[];
  stop_reason: 'end_turn' | 'max_tokens' | 'stop_sequence' | 'tool_use';
  usage: {
    input_tokens: number;
    output_tokens: number;
    cache_creation_input_tokens?: number;
    cache_read_input_tokens?: number;
  };
}

interface AnthropicStreamEvent {
  type: string;
  message?: AnthropicResponse;
  index?: number;
  content_block?: AnthropicContentBlock;
  delta?: {
    type: string;
    text?: string;
    thinking?: string;
    partial_json?: string;
    stop_reason?: string;
  };
  usage?: {
    input_tokens?: number;
    output_tokens?: number;
    cache_creation_input_tokens?: number;
    cache_read_input_tokens?: number;
  };
}

// ============================================================================
// 转换函数
// ============================================================================

function unifiedContentToAnthropic(content: string | ContentBlock[] | undefined): AnthropicContentBlock[] {
  if (!content) {
    return [{ type: 'text', text: '' }];
  }
  
  if (typeof content === 'string') {
    return [{ type: 'text', text: content }];
  }

  if (!Array.isArray(content) || content.length === 0) {
    return [{ type: 'text', text: '' }];
  }

  return content.map((block): AnthropicContentBlock => {
    switch (block.type) {
      case 'text':
        return { type: 'text', text: block.text };
      case 'image':
        return {
          type: 'image',
          source: {
            type: 'base64',
            media_type: block.source.mediaType || 'image/png',
            data: block.source.data || '',
          },
        };
      case 'tool_use':
        return {
          type: 'tool_use',
          id: block.id,
          name: block.name,
          input: block.input,
        };
      case 'tool_result':
        return {
          type: 'tool_result',
          tool_use_id: block.toolUseId,
          content: typeof block.content === 'string'
            ? block.content
            : block.content.map((b) => unifiedContentToAnthropic([b])[0]),
          is_error: block.isError,
        };
      case 'thinking':
        return { type: 'thinking', thinking: block.thinking };
      default:
        return { type: 'text', text: '' };
    }
  });
}

function anthropicContentToUnified(content: AnthropicContentBlock[]): ContentBlock[] {
  return content.map((block): ContentBlock => {
    switch (block.type) {
      case 'text':
        return { type: 'text', text: block.text || '' };
      case 'thinking':
        return { type: 'thinking', thinking: block.thinking || '' };
      case 'tool_use':
        return {
          type: 'tool_use',
          id: block.id || '',
          name: block.name || '',
          input: block.input || {},
        };
      case 'tool_result':
        return {
          type: 'tool_result',
          toolUseId: block.tool_use_id || '',
          content: typeof block.content === 'string'
            ? block.content
            : anthropicContentToUnified(block.content as AnthropicContentBlock[]),
          isError: block.is_error,
        };
      case 'image':
        return {
          type: 'image',
          source: {
            type: 'base64',
            mediaType: block.source?.media_type,
            data: block.source?.data,
          },
        };
      default:
        return { type: 'text', text: '' };
    }
  });
}

function mapAnthropicStopReason(reason: string): StopReason {
  switch (reason) {
    case 'end_turn':
      return 'end_turn';
    case 'max_tokens':
      return 'max_tokens';
    case 'stop_sequence':
      return 'stop_sequence';
    case 'tool_use':
      return 'tool_use';
    default:
      return 'end_turn';
  }
}

// ============================================================================
// Anthropic 协议转换器
// ============================================================================

export const anthropicConverter: ProtocolConverter = {
  name: 'anthropic',

  request: {
    toUnified(req: unknown): UnifiedRequest {
      const r = req as AnthropicRequest;
      const messages: UnifiedMessage[] = r.messages.map((msg) => ({
        role: msg.role,
        content: typeof msg.content === 'string'
          ? msg.content
          : anthropicContentToUnified(msg.content),
      }));

      let systemPrompt: string | undefined;
      if (typeof r.system === 'string') {
        systemPrompt = r.system;
      } else if (Array.isArray(r.system)) {
        systemPrompt = r.system.map((s) => s.text).join('\n');
      }

      return {
        model: r.model,
        messages,
        stream: r.stream,
        maxTokens: r.max_tokens,
        temperature: r.temperature,
        topP: r.top_p,
        stopSequences: r.stop_sequences,
        systemPrompt,
        tools: r.tools?.map((t) => ({
          name: t.name,
          description: t.description,
          inputSchema: t.input_schema as any,
        })),
        toolChoice: r.tool_choice?.type === 'auto' ? 'auto'
          : r.tool_choice?.type === 'any' ? 'required'
          : r.tool_choice?.type === 'tool' && r.tool_choice.name
            ? { type: 'tool', name: r.tool_choice.name }
            : undefined,
        reasoningEffort: r.thinking?.type === 'enabled' ? 'high' : undefined,
        reasoningBudget: r.thinking?.budget_tokens,
        raw: r as any,
      };
    },

    fromUnified(req: UnifiedRequest): AnthropicRequest {
      // 先转换所有消息
      const rawMessages: AnthropicMessage[] = req.messages.map((msg) => ({
        role: msg.role === 'user' || msg.role === 'tool' ? 'user' : 'assistant',
        content: unifiedContentToAnthropic(
          typeof msg.content === 'string' ? msg.content : msg.content
        ),
      }));

      // 合并连续的同角色消息（Anthropic 要求 user/assistant 交替）
      const messages: AnthropicMessage[] = [];
      for (const msg of rawMessages) {
        const lastMsg = messages[messages.length - 1];
        if (lastMsg && lastMsg.role === msg.role) {
          // 合并 content 数组
          if (Array.isArray(lastMsg.content) && Array.isArray(msg.content)) {
            lastMsg.content.push(...msg.content);
          } else if (Array.isArray(lastMsg.content)) {
            lastMsg.content.push({ type: 'text', text: String(msg.content) });
          }
        } else {
          messages.push(msg);
        }
      }

      const result: AnthropicRequest = {
        model: req.model,
        messages,
        max_tokens: req.maxTokens || 4096,
        stream: req.stream,
      };

      // 处理 system prompt
      if (req.systemPrompt) {
        // 如果有 cache_hints.system，使用带 cache_control 的格式
        if (req.cache_hints?.system) {
          result.system = [{
            type: 'text',
            text: req.systemPrompt,
            cache_control: req.cache_hints.system,
          }];
        } else {
          result.system = req.systemPrompt;
        }
      }
      if (req.temperature !== undefined) {
        result.temperature = req.temperature;
      }
      if (req.topP !== undefined) {
        result.top_p = req.topP;
      }
      if (req.stopSequences) {
        result.stop_sequences = req.stopSequences;
      }
      if (req.tools) {
        result.tools = req.tools.map((t, index) => {
          const tool: AnthropicTool = {
            name: t.name,
            description: t.description,
            input_schema: t.inputSchema,
          };
          // 如果有 cache_hints.tools，在最后一个 tool 上添加 cache_control
          if (req.cache_hints?.tools && index === req.tools!.length - 1) {
            (tool as any).cache_control = req.cache_hints.tools;
          }
          return tool;
        });
      }
      if (req.toolChoice) {
        if (req.toolChoice === 'auto') {
          result.tool_choice = { type: 'auto' };
        } else if (req.toolChoice === 'required') {
          result.tool_choice = { type: 'any' };
        } else if (req.toolChoice === 'none') {
          // Anthropic doesn't have 'none', just don't send tools
        } else if (typeof req.toolChoice === 'object') {
          result.tool_choice = { type: 'tool', name: req.toolChoice.name };
        }
      }
      if (req.reasoningEffort && req.reasoningEffort !== 'disabled') {
        result.thinking = {
          type: 'enabled',
          budget_tokens: req.reasoningBudget || 10000,
        };
      }

      // 处理 user_messages cache_hints（缓存倒数 N 条 user 消息）
      if (req.cache_hints?.user_messages) {
        const { count, cache } = req.cache_hints.user_messages;
        // 找到所有 user 消息的索引
        const userMessageIndices: number[] = [];
        result.messages.forEach((msg, idx) => {
          if (msg.role === 'user') {
            userMessageIndices.push(idx);
          }
        });

        if (userMessageIndices.length > 0) {
          // 计算需要缓存的消息数量（不超过实际 user 消息数量，也不超过 4 个 breakpoints）
          const actualCount = Math.min(count, userMessageIndices.length, 4);
          
          // 从倒数开始，缓存最后 N 条 user 消息
          for (let i = 0; i < actualCount; i++) {
            const targetUserIndex = userMessageIndices.length - 1 - i;
            const msgIndex = userMessageIndices[targetUserIndex];
            const targetMsg = result.messages[msgIndex];
            
            // 在消息的最后一个 content block 上添加 cache_control
            if (Array.isArray(targetMsg.content) && targetMsg.content.length > 0) {
              const lastBlock = targetMsg.content[targetMsg.content.length - 1];
              (lastBlock as any).cache_control = cache;
            }
          }
        }
      }

      return result;
    },
  },

  streamResponse: {
    toUnified(chunk: unknown): UnifiedStreamChunk | null {
      const event = chunk as AnthropicStreamEvent;

      switch (event.type) {
        case 'message_start':
          return {
            type: 'message_start',
            id: event.message?.id,
            model: event.message?.model,
            usage: event.message?.usage ? {
              inputTokens: event.message.usage.input_tokens,
              outputTokens: event.message.usage.output_tokens,
              cacheReadTokens: event.message.usage.cache_read_input_tokens,
              cacheWriteTokens: event.message.usage.cache_creation_input_tokens,
            } : undefined,
          };

        case 'content_block_start':
          if (!event.content_block) return null;
          const block = event.content_block;
          return {
            type: 'content_block_start',
            index: event.index,
            contentBlock: block.type === 'text'
              ? { type: 'text', text: block.text || '' }
              : block.type === 'thinking'
                ? { type: 'thinking', thinking: block.thinking || '' }
                : block.type === 'tool_use'
                  ? { type: 'tool_use', id: block.id || '', name: block.name || '', input: {} }
                  : { type: 'text', text: '' },
          };

        case 'content_block_delta':
          if (!event.delta) return null;
          if (event.delta.type === 'text_delta') {
            return {
              type: 'content_block_delta',
              index: event.index,
              delta: { type: 'text_delta', text: event.delta.text },
            };
          }
          if (event.delta.type === 'thinking_delta') {
            return {
              type: 'content_block_delta',
              index: event.index,
              delta: { type: 'thinking_delta', thinking: event.delta.thinking },
            };
          }
          if (event.delta.type === 'input_json_delta') {
            return {
              type: 'content_block_delta',
              index: event.index,
              delta: { type: 'tool_use_delta', partialJson: event.delta.partial_json },
            };
          }
          return null;

        case 'content_block_stop':
          return {
            type: 'content_block_stop',
            index: event.index,
          };

        case 'message_delta':
          return {
            type: 'message_delta',
            stopReason: event.delta?.stop_reason
              ? mapAnthropicStopReason(event.delta.stop_reason)
              : undefined,
            usage: event.usage ? {
              inputTokens: event.usage.input_tokens || 0,
              outputTokens: event.usage.output_tokens || 0,
              cacheReadTokens: event.usage.cache_read_input_tokens,
              cacheWriteTokens: event.usage.cache_creation_input_tokens,
            } : undefined,
          };

        case 'message_stop':
          return { type: 'message_stop' };

        default:
          return null;
      }
    },

    fromUnified(chunk: UnifiedStreamChunk, ctx: StreamContext): unknown[] {
      const results: AnthropicStreamEvent[] = [];

      switch (chunk.type) {
        case 'message_start':
          ctx.id = chunk.id;
          ctx.model = chunk.model;
          ctx.blockCount = 0;
          results.push({
            type: 'message_start',
            message: {
              id: chunk.id || 'msg_' + Date.now(),
              model: chunk.model || 'claude-3',
              type: 'message',
              role: 'assistant',
              content: [],
              stop_reason: 'end_turn',
              usage: chunk.usage ? {
                input_tokens: chunk.usage.inputTokens,
                output_tokens: chunk.usage.outputTokens,
                cache_read_input_tokens: chunk.usage.cacheReadTokens,
                cache_creation_input_tokens: chunk.usage.cacheWriteTokens,
              } : { input_tokens: 0, output_tokens: 0 },
            },
          });
          break;

        case 'content_block_start':
          results.push({
            type: 'content_block_start',
            index: chunk.index ?? ctx.blockCount ?? 0,
            content_block: chunk.contentBlock?.type === 'text'
              ? { type: 'text', text: '' }
              : chunk.contentBlock?.type === 'thinking'
                ? { type: 'thinking', thinking: '' }
                : chunk.contentBlock?.type === 'tool_use'
                  ? { type: 'tool_use', id: chunk.contentBlock.id, name: chunk.contentBlock.name, input: {} }
                  : { type: 'text', text: '' },
          });
          ctx.blockCount = (ctx.blockCount ?? 0) + 1;
          break;

        case 'content_block_delta':
          if (chunk.delta?.type === 'text_delta') {
            results.push({
              type: 'content_block_delta',
              index: chunk.index ?? 0,
              delta: { type: 'text_delta', text: chunk.delta.text },
            });
          } else if (chunk.delta?.type === 'thinking_delta') {
            results.push({
              type: 'content_block_delta',
              index: chunk.index ?? 0,
              delta: { type: 'thinking_delta', thinking: chunk.delta.thinking },
            });
          } else if (chunk.delta?.type === 'tool_use_delta') {
            results.push({
              type: 'content_block_delta',
              index: chunk.index ?? 0,
              delta: { type: 'input_json_delta', partial_json: chunk.delta.partialJson },
            });
          }
          break;

        case 'content_block_stop':
          results.push({
            type: 'content_block_stop',
            index: chunk.index ?? 0,
          });
          break;

        case 'message_delta':
          results.push({
            type: 'message_delta',
            delta: {
              type: 'message_delta',
              stop_reason: chunk.stopReason,
            },
            usage: chunk.usage ? {
              input_tokens: chunk.usage.inputTokens,
              output_tokens: chunk.usage.outputTokens,
              cache_read_input_tokens: chunk.usage.cacheReadTokens,
              cache_creation_input_tokens: chunk.usage.cacheWriteTokens,
            } : undefined,
          });
          break;

        case 'message_stop':
          results.push({ type: 'message_stop' });
          break;
      }

      return results;
    },
  },

  nonStreamResponse: {
    toUnified(res: unknown): UnifiedResponse {
      const r = res as AnthropicResponse;
      return {
        id: r.id,
        model: r.model,
        content: anthropicContentToUnified(r.content),
        stopReason: mapAnthropicStopReason(r.stop_reason),
        usage: {
          inputTokens: r.usage.input_tokens,
          outputTokens: r.usage.output_tokens,
          cacheReadTokens: r.usage.cache_read_input_tokens,
          cacheWriteTokens: r.usage.cache_creation_input_tokens,
        },
      };
    },

    fromUnified(res: UnifiedResponse): AnthropicResponse {
      return {
        id: res.id,
        model: res.model,
        type: 'message',
        role: 'assistant',
        content: unifiedContentToAnthropic(res.content) as AnthropicContentBlock[],
        stop_reason: res.stopReason as any,
        usage: {
          input_tokens: res.usage.inputTokens,
          output_tokens: res.usage.outputTokens,
          cache_read_input_tokens: res.usage.cacheReadTokens,
          cache_creation_input_tokens: res.usage.cacheWriteTokens,
        },
      };
    },
  },

  buildHeaders(apiKey: string): Record<string, string> {
    return {
      'Content-Type': 'application/json',
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01',
    };
  },
};
