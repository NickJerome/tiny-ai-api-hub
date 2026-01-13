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
// OpenAI Responses API 类型定义 (新版 API)
// ============================================================================

interface ResponsesInputItem {
  type: 'message';
  role: 'user' | 'assistant' | 'system' | 'developer';
  content: ResponsesContentPart[];
}

interface ResponsesContentPart {
  type: 'input_text' | 'input_image' | 'output_text';
  text?: string;
  image_url?: string;
  detail?: string;
}

interface ResponsesTool {
  type: 'function';
  name: string;
  description?: string;
  parameters: Record<string, unknown>;
}

interface ResponsesRequest {
  model: string;
  input: ResponsesInputItem[];
  instructions?: string;
  max_output_tokens?: number;
  temperature?: number;
  top_p?: number;
  tools?: ResponsesTool[];
  tool_choice?: 'auto' | 'none' | 'required' | { type: 'function'; name: string };
  stream?: boolean;
  reasoning?: {
    effort?: 'low' | 'medium' | 'high';
  };
}

interface ResponsesOutputItem {
  type: 'message';
  role: 'assistant';
  content: ResponsesOutputContent[];
}

interface ResponsesOutputContent {
  type: 'output_text' | 'refusal' | 'tool_use';
  text?: string;
  refusal?: string;
  id?: string;
  name?: string;
  arguments?: string;
}

interface ResponsesResponse {
  id: string;
  model: string;
  output: ResponsesOutputItem[];
  stop_reason: 'end_turn' | 'max_tokens' | 'tool_use' | 'refusal';
  usage: {
    input_tokens: number;
    output_tokens: number;
    input_tokens_details?: {
      cached_tokens?: number;
    };
    output_tokens_details?: {
      reasoning_tokens?: number;
    };
  };
}

interface ResponsesStreamEvent {
  type: string;
  response?: ResponsesResponse;
  item?: ResponsesOutputItem | ResponsesFunctionCallItem;
  content_index?: number;
  output_index?: number;
  delta?: string;
  part?: ResponsesOutputContent;
  item_id?: string;
}

// Function call item in stream
interface ResponsesFunctionCallItem {
  type: 'function_call';
  id?: string;
  call_id?: string;
  name?: string;
  arguments?: string;
  status?: string;
}

// ============================================================================
// 转换函数
// ============================================================================

function unifiedMessageToResponses(msg: UnifiedMessage): ResponsesInputItem {
  const parts: ResponsesContentPart[] = [];
  const isAssistant = msg.role === 'assistant';
  const textType = isAssistant ? 'output_text' : 'input_text';

  if (typeof msg.content === 'string') {
    parts.push({ type: textType, text: msg.content });
  } else {
    for (const block of msg.content) {
      switch (block.type) {
        case 'text':
          parts.push({ type: textType, text: block.text });
          break;
        case 'image':
          if (!isAssistant) {
            if (block.source.type === 'base64') {
              parts.push({
                type: 'input_image',
                image_url: `data:${block.source.mediaType};base64,${block.source.data}`,
              });
            } else if (block.source.url) {
              parts.push({
                type: 'input_image',
                image_url: block.source.url,
              });
            }
          }
          break;
      }
    }
  }

  // Ensure at least one content part
  if (parts.length === 0) {
    parts.push({ type: textType, text: '' });
  }

  return {
    type: 'message',
    role: msg.role === 'assistant' ? 'assistant' : msg.role === 'system' ? 'system' : msg.role === 'developer' ? 'developer' : 'user',
    content: parts,
  };
}

function responsesOutputToUnified(output: ResponsesOutputItem[]): ContentBlock[] {
  const blocks: ContentBlock[] = [];

  for (const item of output) {
    for (const content of item.content) {
      switch (content.type) {
        case 'output_text':
          if (content.text) {
            blocks.push({ type: 'text', text: content.text });
          }
          break;
        case 'tool_use':
          blocks.push({
            type: 'tool_use',
            id: content.id || '',
            name: content.name || '',
            input: JSON.parse(content.arguments || '{}'),
          });
          break;
        case 'refusal':
          if (content.refusal) {
            blocks.push({ type: 'text', text: `[Refusal] ${content.refusal}` });
          }
          break;
      }
    }
  }

  return blocks;
}

function mapResponsesStopReason(reason: string): StopReason {
  switch (reason) {
    case 'end_turn':
      return 'end_turn';
    case 'max_tokens':
      return 'max_tokens';
    case 'tool_use':
      return 'tool_use';
    default:
      return 'end_turn';
  }
}

// ============================================================================
// OpenAI Responses 协议转换器
// ============================================================================

export const openaiResponsesConverter: ProtocolConverter = {
  name: 'openai-responses',

  request: {
    toUnified(req: unknown): UnifiedRequest {
      const r = req as ResponsesRequest;
      const messages: UnifiedMessage[] = [];

      for (const item of r.input) {
        if (item.role === 'system') {
          continue; // System is handled separately
        }
        const content: ContentBlock[] = [];
        // Handle both string and array content formats
        if (typeof (item as any).content === 'string') {
          const text = (item as any).content as string;
          if (text) {
            content.push({ type: 'text', text });
          }
        } else if (Array.isArray(item.content)) {
          for (const part of item.content) {
            if ((part.type === 'input_text' || part.type === 'output_text') && part.text) {
              content.push({ type: 'text', text: part.text });
            }
          }
        }
        messages.push({
          role: item.role === 'developer' ? 'developer' : item.role,
          content: content.length === 1 && content[0].type === 'text'
            ? (content[0] as any).text
            : content,
        });
      }

      // Extract system prompt
      let systemPrompt: string | undefined;
      if (r.instructions) {
        systemPrompt = r.instructions;
      } else {
        const systemItem = r.input.find((i) => i.role === 'system');
        if (systemItem) {
          // Handle both string and array content formats
          if (typeof (systemItem as any).content === 'string') {
            systemPrompt = (systemItem as any).content as string;
          } else if (Array.isArray(systemItem.content)) {
            systemPrompt = systemItem.content.find((p) => p.type === 'input_text')?.text;
          }
        }
      }

      return {
        model: r.model,
        messages,
        stream: r.stream,
        maxTokens: r.max_output_tokens,
        temperature: r.temperature,
        topP: r.top_p,
        systemPrompt,
        tools: r.tools?.map((t) => ({
          name: t.name,
          description: t.description,
          inputSchema: t.parameters as any,
        })),
        toolChoice: typeof r.tool_choice === 'string'
          ? r.tool_choice
          : r.tool_choice?.name
            ? { type: 'tool', name: r.tool_choice.name }
            : undefined,
        reasoningEffort: r.reasoning?.effort,
        raw: r as any,
      };
    },

    fromUnified(req: UnifiedRequest): ResponsesRequest {
      const input: ResponsesInputItem[] = [];

      for (const msg of req.messages) {
        input.push(unifiedMessageToResponses(msg));
      }

      const result: ResponsesRequest = {
        model: req.model,
        input,
        stream: req.stream,
      };

      if (req.systemPrompt) {
        result.instructions = req.systemPrompt;
      }
      if (req.maxTokens) {
        result.max_output_tokens = req.maxTokens;
      }
      if (req.temperature !== undefined) {
        result.temperature = req.temperature;
      }
      if (req.topP !== undefined) {
        result.top_p = req.topP;
      }
      if (req.tools) {
        result.tools = req.tools.map((t) => ({
          type: 'function',
          name: t.name,
          description: t.description,
          parameters: t.inputSchema,
        }));
      }
      if (req.toolChoice) {
        if (typeof req.toolChoice === 'string') {
          result.tool_choice = req.toolChoice;
        } else {
          result.tool_choice = { type: 'function', name: req.toolChoice.name };
        }
      }
      if (req.reasoningEffort && req.reasoningEffort !== 'disabled') {
        result.reasoning = { effort: req.reasoningEffort };
      }

      return result;
    },
  },

  streamResponse: {
    toUnified(chunk: unknown): UnifiedStreamChunk | null {
      const event = chunk as ResponsesStreamEvent;

      switch (event.type) {
        case 'response.created':
          return {
            type: 'message_start',
            id: event.response?.id,
            model: event.response?.model,
          };

        case 'response.output_item.added':
          // Check if it's a function_call item
          if (event.item && (event.item as ResponsesFunctionCallItem).type === 'function_call') {
            const fcItem = event.item as ResponsesFunctionCallItem;
            return {
              type: 'content_block_start',
              index: event.output_index ?? 0,
              contentBlock: {
                type: 'tool_use',
                id: fcItem.call_id || fcItem.id || '',
                name: fcItem.name || '',
                input: {},
              },
            };
          }
          return {
            type: 'content_block_start',
            index: event.output_index ?? 0,
            contentBlock: { type: 'text', text: '' },
          };

        case 'response.content_part.added':
          if (event.part?.type === 'tool_use') {
            return {
              type: 'content_block_start',
              index: event.content_index ?? 0,
              contentBlock: {
                type: 'tool_use',
                id: event.part.id || '',
                name: event.part.name || '',
                input: {},
              },
            };
          }
          return null;

        case 'response.output_text.delta':
          return {
            type: 'content_block_delta',
            index: event.content_index ?? 0,
            delta: { type: 'text_delta', text: event.delta },
          };

        case 'response.function_call_arguments.delta':
          return {
            type: 'content_block_delta',
            index: event.output_index ?? event.content_index ?? 0,
            delta: { type: 'tool_use_delta', partialJson: event.delta },
          };

        case 'response.content_part.done':
          return {
            type: 'content_block_stop',
            index: event.content_index ?? 0,
          };

        case 'response.completed':
        case 'response.done':
          return {
            type: 'message_delta',
            stopReason: event.response?.stop_reason
              ? mapResponsesStopReason(event.response.stop_reason)
              : 'end_turn',
            usage: event.response?.usage ? {
              inputTokens: event.response.usage.input_tokens,
              outputTokens: event.response.usage.output_tokens,
              cacheReadTokens: event.response.usage.input_tokens_details?.cached_tokens,
            } : undefined,
          };

        default:
          return null;
      }
    },

    fromUnified(chunk: UnifiedStreamChunk, ctx: StreamContext): unknown[] {
      const results: ResponsesStreamEvent[] = [];

      switch (chunk.type) {
        case 'message_start':
          ctx.id = chunk.id;
          ctx.model = chunk.model;
          results.push({
            type: 'response.created',
            response: {
              id: chunk.id || 'resp_' + Date.now(),
              model: chunk.model || '',
              output: [],
              stop_reason: 'end_turn',
              usage: { input_tokens: 0, output_tokens: 0 },
            },
          });
          break;

        case 'content_block_start':
          if (chunk.contentBlock?.type === 'text') {
            results.push({
              type: 'response.output_item.added',
              output_index: chunk.index ?? 0,
              item: {
                type: 'message',
                role: 'assistant',
                content: [{ type: 'output_text', text: '' }],
              },
            });
          } else if (chunk.contentBlock?.type === 'tool_use') {
            results.push({
              type: 'response.content_part.added',
              content_index: chunk.index ?? 0,
              part: {
                type: 'tool_use',
                id: chunk.contentBlock.id,
                name: chunk.contentBlock.name,
                arguments: '',
              },
            });
          }
          break;

        case 'content_block_delta':
          if (chunk.delta?.type === 'text_delta') {
            results.push({
              type: 'response.output_text.delta',
              content_index: chunk.index ?? 0,
              delta: chunk.delta.text,
            });
          } else if (chunk.delta?.type === 'tool_use_delta') {
            results.push({
              type: 'response.function_call_arguments.delta',
              content_index: chunk.index ?? 0,
              delta: chunk.delta.partialJson,
            });
          }
          break;

        case 'content_block_stop':
          results.push({
            type: 'response.content_part.done',
            content_index: chunk.index ?? 0,
          });
          break;

        case 'message_delta':
          const inputTokens = chunk.usage?.inputTokens || 0;
          const outputTokens = chunk.usage?.outputTokens || 0;
          results.push({
            type: 'response.completed',
            response: {
              id: ctx.id || 'resp_' + Date.now(),
              model: ctx.model || '',
              output: [],
              stop_reason: chunk.stopReason as any || 'end_turn',
              usage: {
                input_tokens: inputTokens,
                output_tokens: outputTokens,
                total_tokens: inputTokens + outputTokens,
                input_tokens_details: chunk.usage?.cacheReadTokens
                  ? { cached_tokens: chunk.usage.cacheReadTokens }
                  : undefined,
              },
            },
          });
          break;
      }

      return results;
    },
  },

  nonStreamResponse: {
    toUnified(res: unknown): UnifiedResponse {
      const r = res as ResponsesResponse;
      return {
        id: r.id,
        model: r.model,
        content: responsesOutputToUnified(r.output),
        stopReason: mapResponsesStopReason(r.stop_reason),
        usage: {
          inputTokens: r.usage.input_tokens,
          outputTokens: r.usage.output_tokens,
          cacheReadTokens: r.usage.input_tokens_details?.cached_tokens,
        },
      };
    },

    fromUnified(res: UnifiedResponse): ResponsesResponse {
      const outputContent: ResponsesOutputContent[] = [];

      for (const block of res.content) {
        if (block.type === 'text') {
          outputContent.push({ type: 'output_text', text: block.text });
        } else if (block.type === 'tool_use') {
          outputContent.push({
            type: 'tool_use',
            id: block.id,
            name: block.name,
            arguments: JSON.stringify(block.input),
          });
        }
      }

      return {
        id: res.id,
        model: res.model,
        output: [{
          type: 'message',
          role: 'assistant',
          content: outputContent,
        }],
        stop_reason: res.stopReason as any,
        usage: {
          input_tokens: res.usage.inputTokens,
          output_tokens: res.usage.outputTokens,
          input_tokens_details: res.usage.cacheReadTokens
            ? { cached_tokens: res.usage.cacheReadTokens }
            : undefined,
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
