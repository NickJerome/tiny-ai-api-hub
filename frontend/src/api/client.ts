// API 基础地址 - 生产环境使用后端 Worker 地址
const API_BASE = import.meta.env.VITE_API_BASE || '';

async function request<T>(
  endpoint: string,
  options: RequestInit = {}
): Promise<T> {
  const token = localStorage.getItem('token');

  const headers: HeadersInit = {
    'Content-Type': 'application/json',
    ...options.headers,
  };

  if (token) {
    (headers as Record<string, string>)['Authorization'] = `Bearer ${token}`;
  }

  const response = await fetch(`${API_BASE}${endpoint}`, {
    ...options,
    headers,
  });

  if (!response.ok) {
    const error = await response.json().catch(() => ({ message: 'Request failed' }));
    throw new Error(error.message || `HTTP ${response.status}`);
  }

  return response.json();
}

export const api = {
  get: <T>(endpoint: string) => request<T>(endpoint),
  post: <T>(endpoint: string, data: unknown) =>
    request<T>(endpoint, { method: 'POST', body: JSON.stringify(data) }),
  put: <T>(endpoint: string, data: unknown) =>
    request<T>(endpoint, { method: 'PUT', body: JSON.stringify(data) }),
  delete: <T>(endpoint: string) =>
    request<T>(endpoint, { method: 'DELETE' }),
};

// API Types
export interface User {
  id: number;
  email: string;
  name: string;
  isAdmin: boolean;
  dailyQuota: number;
  dailyUsed: number;
}

export interface Config {
  id: number;
  name: string;
  description: string;
  isPublic: boolean;
  // Global Processors
  requestProcessors: string[];
  responseProcessors: string[];
  models: ConfigModel[];
  modelCount?: number; // 列表接口返回
}

export interface ConfigModel {
  id: number;
  name: string;
  displayName: string;
  // 输入输出协议在虚拟模型级别
  inputProtocol: string;
  outputProtocol: string;
  maxTokens: number;
  reasoningEffort: string;
  reasoningBudget: number;
  // 模型级 Processors
  requestProcessors: string[];
  responseProcessors: string[];
  mappings: ModelChannelMapping[];
}

export interface ModelChannelMapping {
  id: number;
  channelModelId: number;
  channelName: string;
  targetModel: string;
  priority: number;
}

export interface Channel {
  id: number;
  name: string;
  inputProtocol: string;
  outputProtocol: string;
  apiBase: string;
  isEnabled: boolean;
  models: ChannelModel[];
}

export interface ChannelModel {
  id: number;
  modelName: string;
  inputPrice: number;
  outputPrice: number;
  cacheReadPrice: number;
  cacheWritePrice: number;
  isEnabled: boolean;
}

export interface ApiKey {
  id: number;
  key: string;
  name: string;
  configId: number;
  configName: string;
  isEnabled: boolean;
  createdAt: string;
}

export interface RequestLog {
  id: number;
  model: string;
  channelName: string;
  isStream: boolean;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  cost: number;
  latencyMs: number;
  ttfbMs: number;
  status: string;
  errorMessage: string;
  // 完整日志数据
  originalRequestHeaders?: string;
  originalRequestBody?: string;
  originalResponseHeaders?: string;
  originalResponseBody?: string;
  convertedRequestHeaders?: string;
  convertedRequestBody?: string;
  convertedResponseHeaders?: string;
  convertedResponseBody?: string;
  createdAt: number; // Unix timestamp in ms
}

export interface ModelStats {
  model: string;
  requests: number;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  cost: number;
}

export interface DashboardStats {
  dailyQuota: number;
  dailyUsed: number;
  totalRequests: number;
  totalTokens: number;
  totalCost: number;
  modelStats: ModelStats[];
  recentRequests: RequestLog[];
}
