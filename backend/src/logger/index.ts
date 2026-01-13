import type { Usage } from '../core/types';
import type { Database } from '../storage/queries';
import { insertLog } from '../storage/queries';

// ============================================================================
// 日志上下文（用于流式收集）
// ============================================================================

export interface RequestLogData {
  headers: Record<string, string>;
  body: unknown;
}

export interface ResponseLogData {
  headers: Record<string, string>;
  body: unknown | unknown[]; // 流式时为数组
}

export interface LogContextOptions {
  db: Database;
  userId: number;
  apiKeyId: number;
  channelId: number;
  channelModelId: number;
  channelName: string;
  model: string;
  isStream: boolean;
  originalRequest: RequestLogData;
  convertedRequest: RequestLogData;
  waitUntil?: (promise: Promise<unknown>) => void;
  logFullRequest?: boolean;  // 是否记录完整请求/响应体
}

export class LogContext {
  private startTime: number;
  private ttfb?: number;
  private db: Database;
  private userId: number;
  private apiKeyId: number;
  private channelId: number;
  private channelModelId: number;
  private channelName: string;
  private model: string;
  private isStream: boolean;
  private originalRequest: RequestLogData;
  private convertedRequest: RequestLogData;
  private waitUntil?: (promise: Promise<unknown>) => void;
  private logFullRequest: boolean;
  private finished = false;
  
  // 响应数据收集
  private originalResponseHeaders: Record<string, string> = {};
  private convertedResponseHeaders: Record<string, string> = {};
  private responseChunks: unknown[] = [];
  private convertedChunks: unknown[] = [];

  constructor(options: LogContextOptions) {
    this.startTime = Date.now();
    this.db = options.db;
    this.userId = options.userId;
    this.apiKeyId = options.apiKeyId;
    this.channelId = options.channelId;
    this.channelModelId = options.channelModelId;
    this.channelName = options.channelName;
    this.model = options.model;
    this.isStream = options.isStream;
    this.originalRequest = options.originalRequest;
    this.convertedRequest = options.convertedRequest;
    this.waitUntil = options.waitUntil;
    this.logFullRequest = options.logFullRequest ?? false;
  }

  /** 记录首字节延迟 */
  markFirstByte(): void {
    if (!this.ttfb) {
      this.ttfb = Date.now() - this.startTime;
    }
  }

  /** 设置原始响应头 */
  setOriginalResponseHeaders(headers: Record<string, string>): void {
    this.originalResponseHeaders = headers;
  }

  /** 设置转换后响应头 */
  setConvertedResponseHeaders(headers: Record<string, string>): void {
    this.convertedResponseHeaders = headers;
  }

  /** 添加原始响应 chunk */
  addResponseChunk(chunk: unknown): void {
    if (this.logFullRequest) {
      this.responseChunks.push(chunk);
    }
  }

  /** 添加转换后响应 chunk */
  addConvertedChunk(chunk: unknown): void {
    if (this.logFullRequest) {
      this.convertedChunks.push(chunk);
    }
  }

  /**
   * 完成并写入日志
   */
  finish(
    usage: Usage | undefined,
    channelModel: { inputPrice: number; outputPrice: number; cacheReadPrice: number; cacheWritePrice: number } | undefined,
    error?: string
  ): void {
    // 防止重复调用
    if (this.finished) return;
    this.finished = true;

    const latencyMs = Date.now() - this.startTime;
    
    // 计算费用
    let cost = 0;
    if (usage && channelModel) {
      const M = 1_000_000;
      cost = (
        (usage.inputTokens / M) * channelModel.inputPrice +
        (usage.outputTokens / M) * channelModel.outputPrice +
        ((usage.cacheReadTokens || 0) / M) * channelModel.cacheReadPrice +
        ((usage.cacheWriteTokens || 0) / M) * channelModel.cacheWritePrice
      );
    }

    // 根据配置决定是否记录完整请求/响应体
    const logPromise = insertLog(this.db, {
      userId: this.userId,
      apiKeyId: this.apiKeyId,
      channelId: this.channelId,
      channelModelId: this.channelModelId,
      channelName: this.channelName,
      model: this.model,
      isStream: this.isStream,
      inputTokens: usage?.inputTokens || 0,
      outputTokens: usage?.outputTokens || 0,
      cacheReadTokens: usage?.cacheReadTokens || 0,
      cacheWriteTokens: usage?.cacheWriteTokens || 0,
      cost,
      latencyMs,
      ttfbMs: this.ttfb,
      // 只有开启 logFullRequest 时才记录完整请求/响应体
      originalRequestHeaders: this.logFullRequest ? JSON.stringify(this.originalRequest.headers) : undefined,
      originalRequestBody: this.logFullRequest ? JSON.stringify(this.originalRequest.body) : undefined,
      originalResponseHeaders: this.logFullRequest ? JSON.stringify(this.originalResponseHeaders) : undefined,
      originalResponseBody: this.logFullRequest ? JSON.stringify(this.isStream ? this.responseChunks : this.responseChunks[0]) : undefined,
      convertedRequestHeaders: this.logFullRequest ? JSON.stringify(this.convertedRequest.headers) : undefined,
      convertedRequestBody: this.logFullRequest ? JSON.stringify(this.convertedRequest.body) : undefined,
      convertedResponseHeaders: this.logFullRequest ? JSON.stringify(this.convertedResponseHeaders) : undefined,
      convertedResponseBody: this.logFullRequest ? JSON.stringify(this.isStream ? this.convertedChunks : this.convertedChunks[0]) : undefined,
      status: error ? 'error' : 'success',
      errorMessage: error,
    }).catch(err => {
      console.error('Failed to write log:', err);
    });

    // 使用 waitUntil 确保日志写入完成
    if (this.waitUntil) {
      this.waitUntil(logPromise);
    }
  }
}

export function createLogContext(options: LogContextOptions): LogContext {
  return new LogContext(options);
}

// 敏感请求头列表（转换后的请求头需要过滤）
const SENSITIVE_HEADERS = [
  'authorization',
  'x-api-key',
  'x-goog-api-key',
  'api-key',
];

/** 过滤敏感请求头 */
export function filterSensitiveHeaders(headers: Record<string, string>): Record<string, string> {
  const filtered: Record<string, string> = {};
  for (const [key, value] of Object.entries(headers)) {
    if (!SENSITIVE_HEADERS.includes(key.toLowerCase())) {
      filtered[key] = value;
    } else {
      filtered[key] = '[REDACTED]';
    }
  }
  return filtered;
}
