import { createApp } from '../../index';
import { createD1Database } from '../../storage/d1';
import { resetDailyQuota, cleanupOldLogs } from '../../storage/queries';
import type { Env } from '../../env.d';

// ============================================================================
// Cloudflare Workers 入口 (纯 API)
// ============================================================================

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const db = createD1Database(env.DB);
    
    // 每次请求创建新的 app 实例，确保 executionCtx 正确传递
    const app = createApp(
      () => db,
      () => ({
        OIDC_ISSUER: env.OIDC_ISSUER,
        OIDC_CLIENT_ID: env.OIDC_CLIENT_ID,
        OIDC_CLIENT_SECRET: env.OIDC_CLIENT_SECRET,
        OIDC_REDIRECT_URI: env.OIDC_REDIRECT_URI,
        JWT_SECRET: env.JWT_SECRET,
        FRONTEND_URL: env.FRONTEND_URL,
        LOG_FULL_REQUEST: env.LOG_FULL_REQUEST,
      }),
      () => ctx
    );

    return app.fetch(request);
  },

  async scheduled(event: ScheduledEvent, env: Env, ctx: ExecutionContext): Promise<void> {
    const db = createD1Database(env.DB);
    
    // Cron Trigger: 每天 UTC 00:00 执行
    // 1. 重置配额
    await resetDailyQuota(db);
    console.log('Daily quota reset completed at', new Date().toISOString());
    
    // 2. 清理过期日志（默认保留 30 天）
    const retentionDays = parseInt(env.LOG_RETENTION_DAYS || '30', 10);
    const deletedCount = await cleanupOldLogs(db, retentionDays);
    console.log(`Cleaned up ${deletedCount} old logs (retention: ${retentionDays} days)`);
  },
};
