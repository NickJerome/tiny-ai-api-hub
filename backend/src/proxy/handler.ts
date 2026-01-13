import { getConverter } from '../protocols/registry';
import { isChannelAvailable, recordSuccess, recordFailure } from './circuit';
import type { ResolvedRoute } from '../storage/queries';
import type { UnifiedRequest, UnifiedStreamChunk, UnifiedResponse, StreamContext, Usage, ProcessorContext } from '../core/types';
import { QuotaExceededError, AllChannelsFailedError, UnsupportedProtocolError } from '../core/errors';
import { getProcessors } from '../processors/registry';
import { LogContext, filterSensitiveHeaders } from '../logger/index';
import type { Database } from '../storage/queries';

// ============================================================================
// SSE 工具函数
// ============================================================================

function encodeSSE(data: unknown): string {
  return `data: ${JSON.stringify(data)}\n\n`;
}

function encodeSSEDone(): string {
  return 'data: [DONE]\n\n';
}

async function* parseSSEStream(body: ReadableStream<Uint8Array>): AsyncGenerator<unknown> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() || '';

      for (const line of lines) {
        if (line.startsWith('data: ')) {
          const data = line.slice(6).trim();
          if (data === '[DONE]') continue;
          try {
            yield JSON.parse(data);
          } catch {
            // Skip invalid JSON
          }
        }
      }
    }
  } finally {
    reader.releaseLock();
  }
}

// ============================================================================
// 费用计算
// ============================================================================

export function calculateCost(
  channelModel: {
    inputPrice: number;
    outputPrice: number;
    cacheReadPrice: number;
    cacheWritePrice: number;
  },
  usage: Usage
): number {
  const M = 1_000_000;
  return (
    (usage.inputTokens / M) * channelModel.inputPrice +
    (usage.outputTokens / M) * channelModel.outputPrice +
    ((usage.cacheReadTokens || 0) / M) * channelModel.cacheReadPrice +
    ((usage.cacheWriteTokens || 0) / M) * channelModel.cacheWritePrice
  );
}

// ============================================================================
// 代理处理结果
// ============================================================================

export interface ProxyResult {
  success: boolean;
  response?: Response;
  usage?: Usage;
  channelModelId?: number;
  error?: { status: number; message: string };
  shouldRetry?: boolean;
}

// ============================================================================
// 判断错误是否可重试
// ============================================================================

function isRetryableError(status: number): boolean {
  // 所有错误都可重试，触发熔断切换到下一个渠道
  return true;
}

// ============================================================================
// 代理请求处理
// ============================================================================

export interface ProxyRequestOptions {
  route: ResolvedRoute;
  requestBody: unknown;
  isStream: boolean;
  db: Database;
  waitUntil?: (promise: Promise<unknown>) => void;
  logFullRequest?: boolean;
  originalHeaders?: Record<string, string>;
}

export async function proxyRequest(options: ProxyRequestOptions): Promise<ProxyResult> {
  const { route, requestBody, isStream, db, waitUntil, logFullRequest, originalHeaders } = options;

  // 1. 检查配额
  if (route.user.dailyUsed >= route.user.dailyQuota) {
    throw new QuotaExceededError();
  }

  // 2. 获取输入协议转换器（从 configModel 获取）
  const inputConverter = getConverter(route.configModel.inputProtocol);
  if (!inputConverter) {
    throw new UnsupportedProtocolError(route.configModel.inputProtocol);
  }

  // 3. 获取输出协议转换器（从 configModel 获取）
  const outputConverter = getConverter(route.configModel.outputProtocol);
  if (!outputConverter) {
    throw new UnsupportedProtocolError(route.configModel.outputProtocol);
  }

  // 4. 转换请求到统一格式
  let unified = inputConverter.request.toUnified(requestBody);

  // 5. 应用处理器（config 级别 + model 级别）
  const configProcessors = route.config.requestProcessors 
    ? JSON.parse(route.config.requestProcessors) 
    : [];
  const modelProcessors = route.configModel.requestProcessors 
    ? JSON.parse(route.configModel.requestProcessors) 
    : [];
  const allProcessors = [...configProcessors, ...modelProcessors];
  
  if (allProcessors.length > 0) {
    const processors = getProcessors(allProcessors);
    for (const { processor, config } of processors) {
      if (processor.processRequest) {
        const ctx: ProcessorContext = { state: {}, config };
        unified = processor.processRequest(unified, ctx);
      }
    }
  }

  // 6. 应用模型配置
  if (route.configModel.maxTokens) {
    unified.maxTokens = route.configModel.maxTokens;
  }
  if (route.configModel.reasoningEffort) {
    if (route.configModel.reasoningEffort === 'disabled') {
      delete unified.reasoningEffort;
      delete unified.reasoningBudget;
    } else {
      unified.reasoningEffort = route.configModel.reasoningEffort as any;
    }
  }
  if (route.configModel.reasoningBudget) {
    unified.reasoningBudget = route.configModel.reasoningBudget;
  }

  // 7. 过滤可用渠道（熔断检查）
  const availableChannels = route.channels.filter((ch) => isChannelAvailable(ch.id));

  if (availableChannels.length === 0) {
    throw new AllChannelsFailedError();
  }

  // 8. 获取响应处理器
  const configResponseProcessors = route.config.responseProcessors 
    ? JSON.parse(route.config.responseProcessors) 
    : [];
  const modelResponseProcessors = route.configModel.responseProcessors 
    ? JSON.parse(route.configModel.responseProcessors) 
    : [];
  const allResponseProcessors = [...configResponseProcessors, ...modelResponseProcessors];
  const responseProcessors = allResponseProcessors.length > 0 ? getProcessors(allResponseProcessors) : [];

  // 9. 按优先级尝试每个渠道
  let lastError: { status: number; message: string } | undefined;

  for (const channel of availableChannels) {
    const result = await tryChannel({
      channel,
      unified,
      isStream,
      outputConverter,
      route,
      db,
      waitUntil,
      requestBody: JSON.stringify(requestBody),
      responseProcessors,
      logFullRequest,
      originalHeaders,
    });

    if (result.success) {
      recordSuccess(channel.id);
      return {
        ...result,
        channelModelId: channel.channelModel.id,
      };
    }

    if (result.error) {
      lastError = result.error;
    }

    if (!result.shouldRetry) {
      // 不可重试的错误，直接返回
      return result;
    }

    // 可重试的错误，记录失败并尝试下一个渠道
    recordFailure(channel.id);
  }

  return {
    success: false,
    error: lastError || { status: 502, message: 'All channels failed or unavailable' },
  };
}

// ============================================================================
// 尝试单个渠道
// ============================================================================

interface TryChannelOptions {
  channel: ResolvedRoute['channels'][0];
  unified: UnifiedRequest;
  isStream: boolean;
  outputConverter: ReturnType<typeof getConverter>;
  route: ResolvedRoute;
  db: Database;
  waitUntil?: (promise: Promise<unknown>) => void;
  requestBody: string;
  responseProcessors: { processor: { processStream?: (chunk: unknown, ctx: ProcessorContext) => unknown[]; processNonStream?: (response: unknown, ctx: ProcessorContext) => unknown }; config: Record<string, unknown> }[];
  logFullRequest?: boolean;
  originalHeaders?: Record<string, string>;
}

async function tryChannel(options: TryChannelOptions): Promise<ProxyResult> {
  const { channel, unified, isStream, outputConverter, route, db, waitUntil, requestBody, responseProcessors, logFullRequest, originalHeaders } = options;

  // 1. 获取渠道的请求转换器
  const channelRequestConverter = getConverter(channel.inputProtocol);
  if (!channelRequestConverter) {
    return { success: false, shouldRetry: true };
  }

  // 2. 获取渠道的响应转换器
  const channelResponseConverter = getConverter(channel.outputProtocol);
  if (!channelResponseConverter) {
    return { success: false, shouldRetry: true };
  }

  // 3. 转换为渠道格式
  const channelRequest = channelRequestConverter.request.fromUnified(unified) as Record<string, unknown>;
  channelRequest.model = channel.channelModel.modelName;
  channelRequest.stream = isStream;

  // 4. 构建请求头
  const convertedHeaders = channelRequestConverter.buildHeaders(channel.apiKey);

  // 5. 创建日志上下文（包含完整请求信息）
  console.log('logFullRequest:', logFullRequest);  // 调试日志
  const logCtx = new LogContext({
    db,
    userId: route.user.id,
    apiKeyId: route.apiKey.id,
    channelId: channel.id,
    channelModelId: channel.channelModel.id,
    channelName: channel.name,
    model: route.configModel.name,
    isStream,
    originalRequest: {
      headers: originalHeaders || {},
      body: JSON.parse(requestBody),
    },
    convertedRequest: {
      headers: filterSensitiveHeaders(convertedHeaders),  // 过滤敏感头
      body: channelRequest,
    },
    waitUntil,
    logFullRequest,
  });

  try {
    // 6. 发送请求
    const response = await fetch(channel.apiBase, {
      method: 'POST',
      headers: convertedHeaders,
      body: JSON.stringify(channelRequest),
    });

    // 记录原始响应头
    const responseHeaders: Record<string, string> = {};
    response.headers.forEach((v, k) => { responseHeaders[k] = v; });
    logCtx.setOriginalResponseHeaders(responseHeaders);

    if (!response.ok) {
      const errorText = await response.text();
      const shouldRetry = isRetryableError(response.status);
      
      // 记录错误响应
      logCtx.addResponseChunk({ error: errorText, status: response.status });
      logCtx.finish(undefined, channel.channelModel, `API error: ${response.status} - ${errorText}`);
      
      return {
        success: false,
        error: { status: response.status, message: errorText },
        shouldRetry,
      };
    }

    // 7. 处理响应
    if (isStream && response.body) {
      const streamResponse = handleStreamResponse(
        response,
        channelResponseConverter!,
        outputConverter!,
        logCtx,
        channel.channelModel,
        responseProcessors
      );
      return { success: true, response: streamResponse };
    } else {
      const jsonResponse = await handleNonStreamResponse(
        response,
        channelResponseConverter!,
        outputConverter!,
        logCtx,
        channel.channelModel,
        responseProcessors
      );
      return { success: true, response: jsonResponse.response, usage: jsonResponse.usage };
    }
  } catch (error) {
    // 网络错误，可重试
    logCtx.finish(undefined, channel.channelModel, error instanceof Error ? error.message : 'Network error');
    return {
      success: false,
      error: { status: 503, message: error instanceof Error ? error.message : 'Network error' },
      shouldRetry: true,
    };
  }
}

// ============================================================================
// 流式响应处理
// ============================================================================

function handleStreamResponse(
  response: Response,
  channelConverter: NonNullable<ReturnType<typeof getConverter>>,
  outputConverter: NonNullable<ReturnType<typeof getConverter>>,
  logCtx: LogContext,
  channelModel: { inputPrice: number; outputPrice: number; cacheReadPrice: number; cacheWritePrice: number },
  responseProcessors: { processor: { processStream?: (chunk: UnifiedStreamChunk, ctx: ProcessorContext) => UnifiedStreamChunk[] }; config: Record<string, unknown> }[]
): Response {
  const streamCtx: StreamContext = {};
  let usage: Usage | undefined;
  
  // 为每个处理器创建独立的上下文
  const processorContexts = responseProcessors.map(({ config }) => ({ state: {}, config }));

  // 设置转换后响应头
  logCtx.setConvertedResponseHeaders({
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    'Connection': 'keep-alive',
  });

  const stream = new ReadableStream({
    async start(controller) {
      const encoder = new TextEncoder();
      let isFirst = true;

      try {
        for await (const chunk of parseSSEStream(response.body!)) {
          if (isFirst) {
            logCtx.markFirstByte();
            isFirst = false;
          }
          
          // 记录原始响应 chunk
          logCtx.addResponseChunk(chunk);

          // 渠道响应 → 统一格式
          let unifiedChunk = channelConverter.streamResponse.toUnified(chunk);
          if (!unifiedChunk) continue;

          // 应用响应处理器（在统一格式上处理）
          let processedChunks: UnifiedStreamChunk[] = [unifiedChunk];
          for (let i = 0; i < responseProcessors.length; i++) {
            const { processor } = responseProcessors[i];
            const ctx = processorContexts[i];
            if (processor.processStream) {
              const newChunks: UnifiedStreamChunk[] = [];
              for (const c of processedChunks) {
                const result = processor.processStream(c, ctx);
                newChunks.push(...result);
              }
              processedChunks = newChunks;
            }
          }

          // 处理每个处理后的统一格式 chunk
          for (const processedChunk of processedChunks) {
            // 收集 usage
            if (processedChunk.usage) {
              if (!usage) {
                usage = processedChunk.usage;
              } else {
                usage = {
                  inputTokens: processedChunk.usage.inputTokens || usage.inputTokens,
                  outputTokens: processedChunk.usage.outputTokens || usage.outputTokens,
                  cacheReadTokens: processedChunk.usage.cacheReadTokens ?? usage.cacheReadTokens,
                  cacheWriteTokens: processedChunk.usage.cacheWriteTokens ?? usage.cacheWriteTokens,
                };
              }
            }

            // 统一格式 → 输出协议
            const outputChunks = outputConverter.streamResponse.fromUnified(processedChunk, streamCtx);
            
            for (const outputChunk of outputChunks) {
              if (outputChunk) {
                // 记录转换后响应 chunk
                logCtx.addConvertedChunk(outputChunk);
                controller.enqueue(encoder.encode(encodeSSE(outputChunk)));
              }
            }
          }
        }

        controller.enqueue(encoder.encode(encodeSSEDone()));
        
        // 流正常结束，记录日志（在 close 之前）
        logCtx.finish(usage, channelModel);
      } catch (e) {
        // 流出错，记录错误日志
        logCtx.finish(usage, channelModel, e instanceof Error ? e.message : 'Stream error');
        controller.error(e);
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      'Connection': 'keep-alive',
    },
  });
}

// ============================================================================
// 非流式响应处理
// ============================================================================

async function handleNonStreamResponse(
  response: Response,
  channelConverter: NonNullable<ReturnType<typeof getConverter>>,
  outputConverter: NonNullable<ReturnType<typeof getConverter>>,
  logCtx: LogContext,
  channelModel: { inputPrice: number; outputPrice: number; cacheReadPrice: number; cacheWritePrice: number },
  responseProcessors: { processor: { processNonStream?: (response: UnifiedResponse, ctx: ProcessorContext) => UnifiedResponse }; config: Record<string, unknown> }[]
): Promise<{ response: Response; usage: Usage }> {
  logCtx.markFirstByte();
  const channelResponse = await response.json();
  
  // 记录原始响应
  logCtx.addResponseChunk(channelResponse);

  // 渠道响应 → 统一格式
  let unified = channelConverter.nonStreamResponse.toUnified(channelResponse);

  // 应用响应处理器（在统一格式上处理）
  for (const { processor, config } of responseProcessors) {
    if (processor.processNonStream) {
      const ctx: ProcessorContext = { state: {}, config };
      unified = processor.processNonStream(unified, ctx);
    }
  }

  // 统一格式 → 输出协议
  const outputResponse = outputConverter.nonStreamResponse.fromUnified(unified);
  
  // 记录转换后响应
  logCtx.addConvertedChunk(outputResponse);
  logCtx.setConvertedResponseHeaders({ 'Content-Type': 'application/json' });

  // 记录日志
  logCtx.finish(unified.usage, channelModel);

  return {
    response: Response.json(outputResponse),
    usage: unified.usage,
  };
}
