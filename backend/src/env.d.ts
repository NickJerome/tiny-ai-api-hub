// Cloudflare Workers Environment Types
export interface Env {
  DB: D1Database;
  OIDC_ISSUER: string;
  OIDC_CLIENT_ID: string;
  OIDC_CLIENT_SECRET: string;
  OIDC_REDIRECT_URI: string;
  JWT_SECRET: string;
  FRONTEND_URL?: string;
  LOG_FULL_REQUEST?: string;  // "true" 或 "false"，是否记录完整请求/响应体
  LOG_RETENTION_DAYS?: string;  // 日志保留天数，默认 30
}

// Extend Hono context
declare module 'hono' {
  interface ContextVariableMap {
    user: {
      id: number;
      email: string;
      name: string;
      isAdmin: boolean;
      dailyQuota: number;
      dailyUsed: number;
    } | null;
  }
}
