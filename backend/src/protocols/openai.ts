import type {
  ProtocolConverter,
  UnifiedRequest,
  UnifiedResponse,
  UnifiedStreamChunk,
  UnifiedMessage,
  ContentBlock,
  StreamContext,
  Usage,
  StopReason,
} from '../core/types';

// ============================================================================
// OpenAI 类型定义
// ============================================================================

interface OpenAIMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content?: string | OpenAIContentPart[] | null;
  name?: string;
  tool_calls?: OpenAIToolCall[];
  tool_call_id?: string;
  reasoning_content?: string;
}

interface OpenAIContentPart {
  type: 'text' | 'image_url';
  text?: string;
  image_url?: { url: string; detail?: string };
}

interface OpenAIToolCall {
  id: string;
  type: 'function';
  function: { name: string; arguments: string };
  index?: number;
}

interface OpenAITool {
  type: 'function';
  function: {
    name: string;
    description?: string;
    parameters: Record<string, unknown>;
  };
}

interface OpenAIRequest {
  model: string;
  messages: OpenAIMessage[];
  stream?: boolean;
  max_tokens?: number;
  max_completion_tokens?: number;
  temperature?: number;
  top_p?: number;
  stop?: string[];
  tools?: OpenAITool[];
  tool_choice?: 'auto' | 'none' | 'required' | { type: 'function'; function: { name: string } };
  reasoning_effort?: 'low' | 'medium' | 'high' | string;
  stream_options?: { include_usage?: boolean };
}

interface OpenAIResponse {
  id: string;
  model: string;
  choices: {
    index: number;
    message: OpenAIMessage;
    finish_reason: string;
  }[];
  usage: {
    prompt_tokens: number;
    completion_tokens: number;
    total_tokens?: number;
    prompt_tokens_details?: {
      cached_tokens?: number;
      audio_tokens?: number;
    };
    completion_tokens_details?: {
      reasoning_tokens?: number;
    };
  };
}

interface OpenAIStreamChunk {
  id: string;
  object: string;
  created: number;
  model: string;
  system_fingerprint?: string;
  choices: {
    index: number;
    delta: Partial<OpenAIMessage>;
    logprobs?: null;
    finish_reason: string | null;
  }[];
  usage?: {
    prompt_tokens: number;
    completion_tokens: number;
    total_tokens?: number;
    prompt_tokens_details?: {
      cached_tokens?: number;
      audio_tokens?: number;
    };
    completion_tokens_details?: {
      reasoning_tokens?: number;
    };
  };
}

// ============================================================================
// 转换函数
// ============================================================================

function unifiedMessageToOpenAI(msg: UnifiedMessage): OpenAIMessage {
  const result: OpenAIMessage = {
    role: msg.role,
    content: null,
  };

  if (typeof msg.content === 'string') {
    result.content = msg.content;
  } else if (Array.isArray(msg.content)) {
    const textParts: string[] = [];
    const imageParts: OpenAIContentPart[] = [];
    const toolCalls: OpenAIToolCall[] = [];

    for (const block of msg.content) {
      switch (block.type) {
        case 'text':
          textParts.push(block.text);
          break;
        case 'image':
          if (block.source.type === 'base64') {
            imageParts.push({
              type: 'image_url',
              image_url: {
                url: `data:${block.source.mediaType};base64,${block.source.data}`,
              },
            });
          } else if (block.source.url) {
            imageParts.push({
              type: 'image_url',
              image_url: { url: block.source.url },
            });
          }
          break;
        case 'tool_use':
          toolCalls.push({
            id: block.id,
            type: 'function',
            function: {
              name: block.name,
              arguments: JSON.stringify(block.input),
            },
          });
          break;
        case 'tool_result':
          result.role = 'tool';
          result.tool_call_id = block.toolUseId;
          result.content = typeof block.content === 'string'
            ? block.content
            : JSON.stringify(block.content);
          return result;
        case 'thinking':
          // OpenAI doesn't have native thinking, include as text
          textParts.push(`<thinking>${block.thinking}</thinking>`);
          break;
      }
    }

    if (toolCalls.length > 0) {
      result.tool_calls = toolCalls;
      result.content = textParts.join('\n') || null;
    } else if (imageParts.length > 0) {
      result.content = [
        ...textParts.map((t) => ({ type: 'text' as const, text: t })),
        ...imageParts,
      ];
    } else {
      result.content = textParts.join('\n');
    }
  }

  if (msg.name) {
    result.name = msg.name;
  }

  return result;
}

function openAIMessageToUnified(msg: OpenAIMessage): UnifiedMessage {
  const content: ContentBlock[] = [];

  if (typeof msg.content === 'string' && msg.content) {
    content.push({ type: 'text', text: msg.content });
  } else if (Array.isArray(msg.content)) {
    for (const part of msg.content) {
      if (part.type === 'text' && part.text) {
        content.push({ type: 'text', text: part.text });
      }
    }
  }

  if (msg.tool_calls) {
    for (const tc of msg.tool_calls) {
      content.push({
        type: 'tool_use',
        id: tc.id,
        name: tc.function.name,
        input: JSON.parse(tc.function.arguments || '{}'),
      });
    }
  }

  if (msg.tool_call_id) {
    return {
      role: 'tool',
      content: [{
        type: 'tool_result',
        toolUseId: msg.tool_call_id,
        content: typeof msg.content === 'string' ? msg.content : '',
      }],
    };
  }

  return {
    role: msg.role === 'tool' ? 'tool' : msg.role,
    content: content.length === 1 && content[0].type === 'text'
      ? content[0].text
      : content,
    name: msg.name,
  };
}

function mapStopReason(reason: string | null): StopReason {
  switch (reason) {
    case 'stop':
      return 'end_turn';
    case 'length':
      return 'max_tokens';
    case 'tool_calls':
      return 'tool_use';
    default:
      return 'end_turn';
  }
}

// ============================================================================
// OpenAI 协议转换器
// ============================================================================

export const openaiConverter: ProtocolConverter = {
  name: 'openai',

  request: {
    toUnified(req: unknown): UnifiedRequest {
      const r = req as OpenAIRequest;
      const messages: UnifiedMessage[] = [];
      let systemPrompt: string | undefined;

      for (const msg of r.messages) {
        if (msg.role === 'system') {
          systemPrompt = typeof msg.content === 'string' ? msg.content : '';
        } else {
          messages.push(openAIMessageToUnified(msg));
        }
      }

      return {
        model: r.model,
        messages,
        stream: r.stream,
        maxTokens: r.max_tokens || r.max_completion_tokens,
        temperature: r.temperature,
        topP: r.top_p,
        stopSequences: r.stop,
        systemPrompt,
        tools: r.tools?.map((t) => ({
          name: t.function.name,
          description: t.function.description,
          inputSchema: t.function.parameters as any,
        })),
        toolChoice: r.tool_choice === 'auto' || r.tool_choice === 'none' || r.tool_choice === 'required'
          ? r.tool_choice
          : r.tool_choice?.function?.name
            ? { type: 'tool', name: r.tool_choice.function.name }
            : undefined,
        reasoningEffort: r.reasoning_effort as any,
        raw: r as any,
      };
    },

    fromUnified(req: UnifiedRequest): OpenAIRequest {
      const messages: OpenAIMessage[] = [];

      if (req.systemPrompt) {
        messages.push({ role: 'system', content: req.systemPrompt });
      }

      for (const msg of req.messages) {
        messages.push(unifiedMessageToOpenAI(msg));
      }

      const result: OpenAIRequest = {
        model: req.model,
        messages,
        stream: req.stream,
      };

      if (req.maxTokens) {
        result.max_tokens = req.maxTokens;
      }
      if (req.temperature !== undefined) {
        result.temperature = req.temperature;
      }
      if (req.topP !== undefined) {
        result.top_p = req.topP;
      }
      if (req.stopSequences) {
        result.stop = req.stopSequences;
      }
      if (req.tools) {
        result.tools = req.tools.map((t) => ({
          type: 'function',
          function: {
            name: t.name,
            description: t.description,
            parameters: t.inputSchema,
          },
        }));
      }
      if (req.toolChoice) {
        if (typeof req.toolChoice === 'string') {
          result.tool_choice = req.toolChoice;
        } else {
          result.tool_choice = {
            type: 'function',
            function: { name: req.toolChoice.name },
          };
        }
      }
      if (req.reasoningEffort && req.reasoningEffort !== 'disabled') {
        result.reasoning_effort = req.reasoningEffort;
      }
      if (req.stream) {
        result.stream_options = { include_usage: true };
      }

      return result;
    },
  },

  streamResponse: {
    toUnified(chunk: unknown): UnifiedStreamChunk | null {
      const c = chunk as OpenAIStreamChunk;
      
      // 处理只有 usage 的最后一个 chunk（choices 为空数组）
      if ((!c.choices || c.choices.length === 0) && c.usage) {
        return {
          type: 'message_delta',
          stopReason: 'end_turn',
          usage: {
            inputTokens: c.usage.prompt_tokens,
            outputTokens: c.usage.completion_tokens,
            cacheReadTokens: c.usage.prompt_tokens_details?.cached_tokens,
            cacheWriteTokens: 0,
          },
        };
      }
      
      if (!c.choices?.[0]) return null;

      const choice = c.choices[0];
      const delta = choice.delta;

      // Message start
      if (delta.role) {
        return {
          type: 'message_start',
          id: c.id,
          model: c.model,
        };
      }

      // Content delta
      if (delta.content) {
        const contentText = typeof delta.content === 'string' ? delta.content : '';
        return {
          type: 'content_block_delta',
          index: 0,
          delta: { type: 'text_delta', text: contentText },
        };
      }

      // Tool call delta
      if (delta.tool_calls?.[0]) {
        const tc = delta.tool_calls[0];
        if (tc.function?.name) {
          return {
            type: 'content_block_start',
            index: tc.index || 0,
            contentBlock: {
              type: 'tool_use',
              id: tc.id || '',
              name: tc.function.name,
              input: {},
            },
          };
        }
        if (tc.function?.arguments) {
          return {
            type: 'content_block_delta',
            index: tc.index || 0,
            delta: { type: 'tool_use_delta', partialJson: tc.function.arguments },
          };
        }
      }

      // Finish
      if (choice.finish_reason) {
        // 从 OpenAI 格式解析 usage
        // prompt_tokens = inputTokens + cacheWriteTokens，但我们无法区分，所以直接作为 inputTokens
        // prompt_tokens_details.cached_tokens = cacheReadTokens
        // completion_tokens = outputTokens
        return {
          type: 'message_delta',
          stopReason: mapStopReason(choice.finish_reason),
          usage: c.usage ? {
            inputTokens: c.usage.prompt_tokens,
            outputTokens: c.usage.completion_tokens,
            cacheReadTokens: c.usage.prompt_tokens_details?.cached_tokens,
            cacheWriteTokens: 0, // OpenAI 格式无法区分 cacheWrite
          } : undefined,
        };
      }

      return null;
    },

    fromUnified(chunk: UnifiedStreamChunk, ctx: StreamContext): unknown[] {
      const results: OpenAIStreamChunk[] = [];
      const id = ctx.id || 'chatcmpl-' + Date.now();
      const model = ctx.model || 'gpt-4';
      const created = Math.floor(Date.now() / 1000);

      // 构建基础 chunk 结构
      const baseChunk = {
        object: 'chat.completion.chunk' as const,
        created,
        system_fingerprint: 'fp_' + Date.now().toString(16),
      };

      switch (chunk.type) {
        case 'message_start':
          ctx.id = chunk.id || id;
          ctx.model = chunk.model || model;
          ctx.blockCount = 0;
          results.push({
            ...baseChunk,
            id: ctx.id,
            model: ctx.model,
            choices: [{ index: 0, delta: { role: 'assistant', content: '' }, logprobs: null, finish_reason: null }],
          });
          break;

        case 'content_block_start':
          if (chunk.contentBlock?.type === 'tool_use') {
            // 初始化工具索引映射
            if (!ctx.toolIndexMap) ctx.toolIndexMap = new Map();
            if (!ctx.toolIdMap) ctx.toolIdMap = new Map();
            
            const originalIndex = chunk.index ?? 0;
            // 如果这个原始索引还没有映射，分配一个新的连续索引
            if (!ctx.toolIndexMap.has(originalIndex)) {
              ctx.toolIndexMap.set(originalIndex, ctx.toolIndexMap.size);
            }
            const mappedIndex = ctx.toolIndexMap.get(originalIndex)!;
            
            // 保存 tool_call id
            ctx.toolIdMap.set(mappedIndex, chunk.contentBlock.id);
            
            results.push({
              ...baseChunk,
              id: ctx.id!,
              model: ctx.model!,
              choices: [{
                index: 0,
                delta: {
                  tool_calls: [{
                    index: mappedIndex,
                    id: chunk.contentBlock.id,
                    type: 'function',
                    function: { name: chunk.contentBlock.name, arguments: '' },
                  }],
                },
                logprobs: null,
                finish_reason: null,
              }],
            });
          }
          break;

        case 'content_block_delta':
          if (chunk.delta?.type === 'text_delta') {
            results.push({
              ...baseChunk,
              id: ctx.id!,
              model: ctx.model!,
              choices: [{ index: 0, delta: { content: chunk.delta.text }, logprobs: null, finish_reason: null }],
            });
          } else if (chunk.delta?.type === 'tool_use_delta') {
            // 使用索引映射获取正确的 index
            const originalIndex = chunk.index ?? 0;
            let mappedIndex = originalIndex;
            
            if (ctx.toolIndexMap && ctx.toolIndexMap.has(originalIndex)) {
              mappedIndex = ctx.toolIndexMap.get(originalIndex)!;
            }
            
            results.push({
              ...baseChunk,
              id: ctx.id!,
              model: ctx.model!,
              choices: [{
                index: 0,
                delta: {
                  tool_calls: [{
                    index: mappedIndex,
                    id: '',
                    type: 'function',
                    function: { name: '', arguments: chunk.delta.partialJson || '' },
                  }],
                },
                logprobs: null,
                finish_reason: null,
              }],
            });
          } else if (chunk.delta?.type === 'thinking_delta') {
            // 将 thinking 内容放到 reasoning_content 字段，让 thinkingTags 处理器处理
            results.push({
              ...baseChunk,
              id: ctx.id!,
              model: ctx.model!,
              choices: [{ index: 0, delta: { reasoning_content: chunk.delta.thinking }, logprobs: null, finish_reason: null }],
            });
          }
          break;

        case 'message_delta':
          const finishReason = chunk.stopReason === 'end_turn' ? 'stop'
            : chunk.stopReason === 'max_tokens' ? 'length'
            : chunk.stopReason === 'tool_use' ? 'tool_calls'
            : 'stop';
          
          // 构建 usage 对象
          // prompt_tokens = inputTokens + cacheWriteTokens
          // prompt_tokens_details.cached_tokens = cacheReadTokens
          // completion_tokens = outputTokens
          let streamUsage: OpenAIStreamChunk['usage'] | undefined;
          if (chunk.usage) {
            const promptTokens = chunk.usage.inputTokens + (chunk.usage.cacheWriteTokens || 0);
            streamUsage = {
              prompt_tokens: promptTokens,
              completion_tokens: chunk.usage.outputTokens,
              total_tokens: promptTokens + chunk.usage.outputTokens,
              prompt_tokens_details: {
                cached_tokens: chunk.usage.cacheReadTokens || 0,
                audio_tokens: 0,
              },
            };
          }
          
          results.push({
            ...baseChunk,
            id: ctx.id!,
            model: ctx.model!,
            choices: [{ index: 0, delta: {}, logprobs: null, finish_reason: finishReason }],
            usage: streamUsage,
          });
          break;

        case 'message_stop':
          // OpenAI doesn't have a separate stop event
          break;
      }

      return results;
    },
  },

  nonStreamResponse: {
    toUnified(res: unknown): UnifiedResponse {
      const r = res as OpenAIResponse;
      const choice = r.choices[0];
      const content: ContentBlock[] = [];

      if (choice.message.content) {
        const contentText = typeof choice.message.content === 'string' 
          ? choice.message.content 
          : choice.message.content.map(p => p.text || '').join('');
        content.push({ type: 'text', text: contentText });
      }

      if (choice.message.tool_calls) {
        for (const tc of choice.message.tool_calls) {
          content.push({
            type: 'tool_use',
            id: tc.id,
            name: tc.function.name,
            input: JSON.parse(tc.function.arguments || '{}'),
          });
        }
      }

      return {
        id: r.id,
        model: r.model,
        content,
        stopReason: mapStopReason(choice.finish_reason),
        usage: {
          inputTokens: r.usage.prompt_tokens,
          outputTokens: r.usage.completion_tokens,
          cacheReadTokens: r.usage.prompt_tokens_details?.cached_tokens,
          cacheWriteTokens: 0, // OpenAI 格式无法区分 cacheWrite
        },
      };
    },

    fromUnified(res: UnifiedResponse): OpenAIResponse {
      let textContent = '';
      let reasoningContent = '';
      const toolCalls: OpenAIToolCall[] = [];

      for (const block of res.content) {
        if (block.type === 'text') {
          textContent += block.text;
        } else if (block.type === 'thinking') {
          // 参照 DeepSeek 的实现，将 thinking 内容放到 reasoning_content 字段
          reasoningContent += block.thinking;
        } else if (block.type === 'tool_use') {
          toolCalls.push({
            id: block.id,
            type: 'function',
            function: {
              name: block.name,
              arguments: JSON.stringify(block.input),
            },
          });
        }
      }

      const finishReason = res.stopReason === 'end_turn' ? 'stop'
        : res.stopReason === 'max_tokens' ? 'length'
        : res.stopReason === 'tool_use' ? 'tool_calls'
        : 'stop';

      // prompt_tokens = inputTokens + cacheWriteTokens
      // prompt_tokens_details.cached_tokens = cacheReadTokens
      // completion_tokens = outputTokens
      const promptTokens = res.usage.inputTokens + (res.usage.cacheWriteTokens || 0);

      return {
        id: res.id,
        model: res.model,
        choices: [{
          index: 0,
          message: {
            role: 'assistant',
            content: textContent || null,
            tool_calls: toolCalls.length > 0 ? toolCalls : undefined,
            reasoning_content: reasoningContent || undefined,
          },
          finish_reason: finishReason,
        }],
        usage: {
          prompt_tokens: promptTokens,
          completion_tokens: res.usage.outputTokens,
          total_tokens: promptTokens + res.usage.outputTokens,
          prompt_tokens_details: {
            cached_tokens: res.usage.cacheReadTokens || 0,
            audio_tokens: 0,
          },
        },
      };
    },
  },

  buildHeaders(apiKey: string): Record<string, string> {
    return {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${apiKey}`,
    };
  },
};
