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
// Gemini 类型定义
// ============================================================================

interface GeminiPart {
  text?: string;
  inlineData?: {
    mimeType: string;
    data: string;
  };
  functionCall?: {
    name: string;
    args: Record<string, unknown>;
  };
  functionResponse?: {
    name: string;
    response: Record<string, unknown>;
  };
}

interface GeminiContent {
  role: 'user' | 'model';
  parts: GeminiPart[];
}

interface GeminiFunctionDeclaration {
  name: string;
  description?: string;
  parameters: Record<string, unknown>;
}

interface GeminiRequest {
  contents: GeminiContent[];
  systemInstruction?: { parts: GeminiPart[] };
  generationConfig?: {
    maxOutputTokens?: number;
    temperature?: number;
    topP?: number;
    stopSequences?: string[];
  };
  tools?: { functionDeclarations: GeminiFunctionDeclaration[] }[];
  toolConfig?: {
    functionCallingConfig?: {
      mode: 'AUTO' | 'ANY' | 'NONE';
      allowedFunctionNames?: string[];
    };
  };
}

interface GeminiCandidate {
  content: GeminiContent;
  finishReason: string;
}

interface GeminiResponse {
  candidates: GeminiCandidate[];
  usageMetadata: {
    promptTokenCount: number;
    candidatesTokenCount: number;
    cachedContentTokenCount?: number;
  };
}

interface GeminiStreamChunk {
  candidates?: GeminiCandidate[];
  usageMetadata?: {
    promptTokenCount: number;
    candidatesTokenCount: number;
    cachedContentTokenCount?: number;
  };
}

// ============================================================================
// 转换函数
// ============================================================================

function unifiedMessageToGemini(msg: UnifiedMessage): GeminiContent | null {
  const parts: GeminiPart[] = [];

  // 处理 content 为 undefined 或 null 的情况
  if (!msg.content) {
    return null;
  }

  if (typeof msg.content === 'string') {
    if (msg.content.trim()) {
      parts.push({ text: msg.content });
    }
  } else if (Array.isArray(msg.content)) {
    for (const block of msg.content) {
      switch (block.type) {
        case 'text':
          if (block.text) {
            parts.push({ text: block.text });
          }
          break;
        case 'image':
          if (block.source.type === 'base64' && block.source.data) {
            parts.push({
              inlineData: {
                mimeType: block.source.mediaType || 'image/png',
                data: block.source.data,
              },
            });
          }
          break;
        case 'tool_use':
          parts.push({
            functionCall: {
              name: block.name,
              args: block.input,
            },
          });
          break;
        case 'tool_result':
          parts.push({
            functionResponse: {
              name: block.toolUseId,
              response: typeof block.content === 'string'
                ? { result: block.content }
                : { result: block.content },
            },
          });
          break;
        case 'thinking':
          // Gemini doesn't have native thinking, include as text
          if (block.thinking) {
            parts.push({ text: `<thinking>${block.thinking}</thinking>` });
          }
          break;
      }
    }
  }

  // Gemini 不接受空的 parts 数组
  if (parts.length === 0) {
    return null;
  }

  // Gemini 只支持 user 和 model 角色
  // system/developer 角色应该通过 systemInstruction 处理，不应该出现在 contents 中
  const role = msg.role === 'assistant' ? 'model' : 'user';

  return {
    role,
    parts,
  };
}

function geminiContentToUnified(content: GeminiContent): ContentBlock[] {
  const blocks: ContentBlock[] = [];

  for (const part of content.parts) {
    if (part.text) {
      blocks.push({ type: 'text', text: part.text });
    }
    if (part.functionCall) {
      blocks.push({
        type: 'tool_use',
        id: `call_${Date.now()}_${Math.random().toString(36).slice(2)}`,
        name: part.functionCall.name,
        input: part.functionCall.args,
      });
    }
  }

  return blocks;
}

function mapGeminiStopReason(reason: string): StopReason {
  switch (reason) {
    case 'STOP':
      return 'end_turn';
    case 'MAX_TOKENS':
      return 'max_tokens';
    case 'SAFETY':
    case 'RECITATION':
    case 'OTHER':
      return 'end_turn';
    default:
      return 'end_turn';
  }
}

// ============================================================================
// Gemini 协议转换器
// ============================================================================

export const geminiConverter: ProtocolConverter = {
  name: 'gemini',

  request: {
    toUnified(req: unknown): UnifiedRequest {
      const r = req as GeminiRequest;
      const messages: UnifiedMessage[] = [];

      for (const content of r.contents) {
        const blocks = geminiContentToUnified(content);
        messages.push({
          role: content.role === 'model' ? 'assistant' : 'user',
          content: blocks.length === 1 && blocks[0].type === 'text'
            ? (blocks[0] as any).text
            : blocks,
        });
      }

      let systemPrompt: string | undefined;
      if (r.systemInstruction?.parts) {
        systemPrompt = r.systemInstruction.parts
          .filter((p) => p.text)
          .map((p) => p.text)
          .join('\n');
      }

      return {
        model: '',
        messages,
        systemPrompt,
        maxTokens: r.generationConfig?.maxOutputTokens,
        temperature: r.generationConfig?.temperature,
        topP: r.generationConfig?.topP,
        stopSequences: r.generationConfig?.stopSequences,
        tools: r.tools?.[0]?.functionDeclarations?.map((f) => ({
          name: f.name,
          description: f.description,
          inputSchema: f.parameters as any,
        })),
        toolChoice: r.toolConfig?.functionCallingConfig?.mode === 'AUTO' ? 'auto'
          : r.toolConfig?.functionCallingConfig?.mode === 'ANY' ? 'required'
          : r.toolConfig?.functionCallingConfig?.mode === 'NONE' ? 'none'
          : undefined,
        raw: r as any,
      };
    },

    fromUnified(req: UnifiedRequest): GeminiRequest {
      // 过滤掉 system/developer 角色的消息（它们应该通过 systemInstruction 处理）
      // 同时过滤掉空内容的消息
      let contents: GeminiContent[] = req.messages
        .filter(msg => msg.role !== 'system' && msg.role !== 'developer')
        .map(unifiedMessageToGemini)
        .filter((c): c is GeminiContent => c !== null);

      // Gemini API 要求 contents 不能为空
      // 如果过滤后为空，添加一个占位消息
      if (contents.length === 0) {
        contents = [{ role: 'user', parts: [{ text: 'Hello' }] }];
      }

      const result: GeminiRequest = {
        contents,
      };

      if (req.systemPrompt) {
        result.systemInstruction = {
          parts: [{ text: req.systemPrompt }],
        };
      }

      const generationConfig: GeminiRequest['generationConfig'] = {};
      if (req.maxTokens) generationConfig.maxOutputTokens = req.maxTokens;
      if (req.temperature !== undefined) generationConfig.temperature = req.temperature;
      if (req.topP !== undefined) generationConfig.topP = req.topP;
      if (req.stopSequences) generationConfig.stopSequences = req.stopSequences;
      if (Object.keys(generationConfig).length > 0) {
        result.generationConfig = generationConfig;
      }

      if (req.tools) {
        result.tools = [{
          functionDeclarations: req.tools.map((t) => ({
            name: t.name,
            description: t.description,
            parameters: t.inputSchema,
          })),
        }];
      }

      if (req.toolChoice) {
        const mode = req.toolChoice === 'auto' ? 'AUTO'
          : req.toolChoice === 'required' ? 'ANY'
          : req.toolChoice === 'none' ? 'NONE'
          : 'AUTO';
        result.toolConfig = {
          functionCallingConfig: { mode },
        };
      }

      return result;
    },
  },

  streamResponse: {
    toUnified(chunk: unknown): UnifiedStreamChunk | null {
      const c = chunk as GeminiStreamChunk;

      if (!c.candidates?.[0]) {
        if (c.usageMetadata) {
          return {
            type: 'message_delta',
            usage: {
              inputTokens: c.usageMetadata.promptTokenCount,
              outputTokens: c.usageMetadata.candidatesTokenCount,
              cacheReadTokens: c.usageMetadata.cachedContentTokenCount,
            },
          };
        }
        return null;
      }

      const candidate = c.candidates[0];
      const parts = candidate.content?.parts || [];

      // Check for finish
      if (candidate.finishReason && candidate.finishReason !== 'STOP') {
        return {
          type: 'message_delta',
          stopReason: mapGeminiStopReason(candidate.finishReason),
          usage: c.usageMetadata ? {
            inputTokens: c.usageMetadata.promptTokenCount,
            outputTokens: c.usageMetadata.candidatesTokenCount,
            cacheReadTokens: c.usageMetadata.cachedContentTokenCount,
          } : undefined,
        };
      }

      // Content delta
      for (const part of parts) {
        if (part.text) {
          return {
            type: 'content_block_delta',
            index: 0,
            delta: { type: 'text_delta', text: part.text },
          };
        }
        if (part.functionCall) {
          return {
            type: 'content_block_start',
            index: 0,
            contentBlock: {
              type: 'tool_use',
              id: `call_${Date.now()}`,
              name: part.functionCall.name,
              input: part.functionCall.args,
            },
          };
        }
      }

      return null;
    },

    fromUnified(chunk: UnifiedStreamChunk, ctx: StreamContext): unknown[] {
      const results: GeminiStreamChunk[] = [];

      switch (chunk.type) {
        case 'message_start':
          ctx.id = chunk.id;
          ctx.model = chunk.model;
          // Gemini doesn't have a separate message_start event
          break;

        case 'content_block_delta':
          if (chunk.delta?.type === 'text_delta') {
            results.push({
              candidates: [{
                content: {
                  role: 'model',
                  parts: [{ text: chunk.delta.text }],
                },
                finishReason: '',
              }],
            });
          }
          break;

        case 'content_block_start':
          if (chunk.contentBlock?.type === 'tool_use') {
            results.push({
              candidates: [{
                content: {
                  role: 'model',
                  parts: [{
                    functionCall: {
                      name: chunk.contentBlock.name,
                      args: chunk.contentBlock.input,
                    },
                  }],
                },
                finishReason: '',
              }],
            });
          }
          break;

        case 'message_delta':
          results.push({
            candidates: [{
              content: { role: 'model', parts: [] },
              finishReason: chunk.stopReason === 'end_turn' ? 'STOP'
                : chunk.stopReason === 'max_tokens' ? 'MAX_TOKENS'
                : 'STOP',
            }],
            usageMetadata: chunk.usage ? {
              promptTokenCount: chunk.usage.inputTokens,
              candidatesTokenCount: chunk.usage.outputTokens,
              cachedContentTokenCount: chunk.usage.cacheReadTokens,
            } : undefined,
          });
          break;
      }

      return results;
    },
  },

  nonStreamResponse: {
    toUnified(res: unknown): UnifiedResponse {
      const r = res as GeminiResponse;
      const candidate = r.candidates[0];

      return {
        id: `gemini_${Date.now()}`,
        model: '',
        content: geminiContentToUnified(candidate.content),
        stopReason: mapGeminiStopReason(candidate.finishReason),
        usage: {
          inputTokens: r.usageMetadata.promptTokenCount,
          outputTokens: r.usageMetadata.candidatesTokenCount,
          cacheReadTokens: r.usageMetadata.cachedContentTokenCount,
        },
      };
    },

    fromUnified(res: UnifiedResponse): GeminiResponse {
      const parts: GeminiPart[] = [];

      for (const block of res.content) {
        if (block.type === 'text') {
          parts.push({ text: block.text });
        } else if (block.type === 'tool_use') {
          parts.push({
            functionCall: {
              name: block.name,
              args: block.input,
            },
          });
        }
      }

      return {
        candidates: [{
          content: { role: 'model', parts },
          finishReason: res.stopReason === 'end_turn' ? 'STOP'
            : res.stopReason === 'max_tokens' ? 'MAX_TOKENS'
            : 'STOP',
        }],
        usageMetadata: {
          promptTokenCount: res.usage.inputTokens,
          candidatesTokenCount: res.usage.outputTokens,
          cachedContentTokenCount: res.usage.cacheReadTokens,
        },
      };
    },
  },

  buildHeaders(apiKey: string): Record<string, string> {
    return {
      'Content-Type': 'application/json',
      'x-goog-api-key': apiKey,
    };
  },
};
