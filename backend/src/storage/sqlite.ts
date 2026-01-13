import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import * as schema from './schema';
import type { Database as DbType } from './queries';

let db: DbType | null = null;

/**
 * 创建 SQLite 数据库连接 (Node.js)
 */
export function createSQLiteDatabase(path: string): DbType {
  if (db) return db;

  const sqlite = new Database(path);
  sqlite.pragma('journal_mode = WAL');

  db = drizzle(sqlite, { schema }) as DbType;
  return db;
}

/**
 * 初始化数据库表结构
 */
export async function initDatabase(path: string): Promise<DbType> {
  const sqlite = new Database(path);
  sqlite.pragma('journal_mode = WAL');

  // 创建表
  sqlite.exec(`
    -- 用户表
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      oidc_sub TEXT UNIQUE NOT NULL,
      email TEXT,
      name TEXT,
      is_admin INTEGER DEFAULT 0,
      daily_quota REAL DEFAULT 0,
      daily_used REAL DEFAULT 0,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    -- 渠道表
    CREATE TABLE IF NOT EXISTS channels (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      owner_id INTEGER REFERENCES users(id),
      name TEXT NOT NULL,
      input_protocol TEXT NOT NULL,
      output_protocol TEXT NOT NULL,
      api_base TEXT NOT NULL,
      api_key TEXT NOT NULL,
      priority INTEGER DEFAULT 0,
      is_enabled INTEGER DEFAULT 1,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    -- 渠道模型表
    CREATE TABLE IF NOT EXISTS channel_models (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      channel_id INTEGER NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
      model_name TEXT NOT NULL,
      input_price REAL DEFAULT 0,
      output_price REAL DEFAULT 0,
      cache_read_price REAL DEFAULT 0,
      cache_write_price REAL DEFAULT 0,
      is_enabled INTEGER DEFAULT 1,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(channel_id, model_name)
    );

    -- 配置表
    CREATE TABLE IF NOT EXISTS configs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      owner_id INTEGER NOT NULL REFERENCES users(id),
      name TEXT NOT NULL,
      description TEXT,
      input_protocol TEXT NOT NULL,
      output_protocol TEXT NOT NULL,
      is_public INTEGER DEFAULT 0,
      request_processors TEXT,
      response_processors TEXT,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    -- 配置模型表
    CREATE TABLE IF NOT EXISTS config_models (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      config_id INTEGER NOT NULL REFERENCES configs(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      display_name TEXT,
      max_tokens INTEGER,
      reasoning_effort TEXT,
      reasoning_budget INTEGER,
      request_processors TEXT,
      response_processors TEXT,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(config_id, name)
    );

    -- 模型渠道映射表
    CREATE TABLE IF NOT EXISTS model_channel_mappings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      config_model_id INTEGER NOT NULL REFERENCES config_models(id) ON DELETE CASCADE,
      channel_model_id INTEGER NOT NULL REFERENCES channel_models(id) ON DELETE CASCADE,
      priority INTEGER DEFAULT 0,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(config_model_id, channel_model_id)
    );

    -- API Keys 表
    CREATE TABLE IF NOT EXISTS api_keys (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id),
      key TEXT UNIQUE NOT NULL,
      name TEXT,
      config_id INTEGER REFERENCES configs(id),
      is_enabled INTEGER DEFAULT 1,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    -- 请求日志表
    CREATE TABLE IF NOT EXISTS request_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id),
      api_key_id INTEGER REFERENCES api_keys(id),
      channel_model_id INTEGER REFERENCES channel_models(id),
      model TEXT,
      input_tokens INTEGER DEFAULT 0,
      output_tokens INTEGER DEFAULT 0,
      cache_read_tokens INTEGER DEFAULT 0,
      cache_write_tokens INTEGER DEFAULT 0,
      cost REAL DEFAULT 0,
      latency_ms INTEGER,
      status TEXT,
      error_message TEXT,
      request_body TEXT,
      response_body TEXT,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );

    -- 索引
    CREATE INDEX IF NOT EXISTS idx_users_oidc_sub ON users(oidc_sub);
    CREATE INDEX IF NOT EXISTS idx_api_keys_key ON api_keys(key);
    CREATE INDEX IF NOT EXISTS idx_request_logs_user_id ON request_logs(user_id);
    CREATE INDEX IF NOT EXISTS idx_request_logs_created_at ON request_logs(created_at);
    CREATE INDEX IF NOT EXISTS idx_channel_models_channel_id ON channel_models(channel_id);
    CREATE INDEX IF NOT EXISTS idx_config_models_config_id ON config_models(config_id);
  `);

  db = drizzle(sqlite, { schema }) as DbType;
  return db;
}

export { schema };
export * from './queries';
