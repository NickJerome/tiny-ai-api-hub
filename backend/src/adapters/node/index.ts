import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { createApp } from '../../index';
import { initDatabase } from '../../storage/sqlite';
import { startCronJobs } from './cron';
import type { Database } from '../../storage/queries';

// ============================================================================
// Node.js 入口
// ============================================================================

let db: Database | null = null;

async function main() {
  // 环境变量
  const DATABASE_URL = process.env.DATABASE_URL || './data.db';
  const PORT = parseInt(process.env.PORT || '3000');
  const OIDC_ISSUER = process.env.OIDC_ISSUER || '';
  const OIDC_CLIENT_ID = process.env.OIDC_CLIENT_ID || '';
  const OIDC_CLIENT_SECRET = process.env.OIDC_CLIENT_SECRET || '';
  const OIDC_REDIRECT_URI = process.env.OIDC_REDIRECT_URI || `http://localhost:${PORT}/auth/callback`;
  const JWT_SECRET = process.env.JWT_SECRET || 'dev-secret-change-in-production';

  // 初始化数据库
  console.log('Initializing database...');
  db = await initDatabase(DATABASE_URL);
  console.log('Database initialized');

  // 创建 App
  const app = createApp(
    () => db!,
    () => ({
      OIDC_ISSUER,
      OIDC_CLIENT_ID,
      OIDC_CLIENT_SECRET,
      OIDC_REDIRECT_URI,
      JWT_SECRET,
    })
  );

  // 静态文件服务（前端）
  app.use('/*', serveStatic({ root: './public' }));

  // 启动定时任务
  startCronJobs(() => db!);

  // 启动服务器
  console.log(`Server running on http://localhost:${PORT}`);
  serve({
    fetch: app.fetch,
    port: PORT,
  });
}

main().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
