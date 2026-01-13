import { drizzle } from 'drizzle-orm/d1';
import * as schema from './schema';
import type { Database } from './queries';

/**
 * 创建 D1 数据库连接 (Cloudflare Workers)
 */
export function createD1Database(d1: D1Database): Database {
  return drizzle(d1, { schema }) as Database;
}

export { schema };
export * from './queries';
