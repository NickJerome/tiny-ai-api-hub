-- ============================================================================
-- LLM API Gateway 数据库 Schema
-- 适用于 Cloudflare D1 和 SQLite
-- ============================================================================

-- 用户表
CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    oidc_sub TEXT UNIQUE NOT NULL,       -- OIDC subject (唯一标识)
    email TEXT,
    name TEXT,
    is_admin INTEGER DEFAULT 0,          -- 首个注册用户自动成为管理员
    daily_quota REAL DEFAULT 0,          -- 每日配额（美元）
    daily_used REAL DEFAULT 0,           -- 今日已用（美元）
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
);

-- 渠道表（管理员创建的公共渠道 + 用户私有渠道）
CREATE TABLE IF NOT EXISTS channels (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    owner_id INTEGER,                    -- NULL=公共渠道, 否则=用户私有渠道
    name TEXT NOT NULL,
    input_protocol TEXT NOT NULL,        -- 发给上游的协议格式 (openai/anthropic/gemini)
    output_protocol TEXT NOT NULL,       -- 上游返回的协议格式
    api_base TEXT NOT NULL,
    api_key TEXT NOT NULL,               -- 明文存储
    priority INTEGER DEFAULT 0,
    is_enabled INTEGER DEFAULT 1,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (owner_id) REFERENCES users(id)
);

-- 渠道提供的模型（含计费信息）
CREATE TABLE IF NOT EXISTS channel_models (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    channel_id INTEGER NOT NULL,
    model_name TEXT NOT NULL,            -- 渠道的真实模型名
    input_price REAL DEFAULT 0,          -- 输入价格 $/M tokens
    output_price REAL DEFAULT 0,         -- 输出价格 $/M tokens
    cache_read_price REAL DEFAULT 0,     -- 缓存读取价格 $/M tokens
    cache_write_price REAL DEFAULT 0,    -- 缓存写入价格 $/M tokens
    is_enabled INTEGER DEFAULT 1,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (channel_id) REFERENCES channels(id) ON DELETE CASCADE,
    UNIQUE(channel_id, model_name)
);

-- 用户配置表
CREATE TABLE IF NOT EXISTS configs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    owner_id INTEGER NOT NULL,
    name TEXT NOT NULL,
    description TEXT,
    is_public INTEGER DEFAULT 0,         -- 是否公开到配置广场
    request_processors TEXT,             -- JSON: 全局请求处理器链
    response_processors TEXT,            -- JSON: 全局响应处理器链
    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (owner_id) REFERENCES users(id)
);

-- 配置中的虚拟模型定义
CREATE TABLE IF NOT EXISTS config_models (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    config_id INTEGER NOT NULL,
    name TEXT NOT NULL,                  -- 虚拟模型名（用户请求时使用）
    display_name TEXT,                   -- 显示名称
    input_protocol TEXT NOT NULL,        -- 用户输入的协议格式
    output_protocol TEXT NOT NULL,       -- 返回给用户的协议格式
    max_tokens INTEGER,
    reasoning_effort TEXT,               -- low/medium/high/disabled
    reasoning_budget INTEGER,
    request_processors TEXT,             -- JSON: 模型级请求处理器（与全局合并）
    response_processors TEXT,            -- JSON: 模型级响应处理器（与全局合并）
    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (config_id) REFERENCES configs(id) ON DELETE CASCADE,
    UNIQUE(config_id, name)
);

-- 虚拟模型到渠道模型的映射（支持多渠道故障转移）
CREATE TABLE IF NOT EXISTS model_channel_mappings (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    config_model_id INTEGER NOT NULL,    -- 虚拟模型 ID
    channel_model_id INTEGER NOT NULL,   -- 渠道模型 ID
    priority INTEGER DEFAULT 0,          -- 优先级（越小越优先）
    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (config_model_id) REFERENCES config_models(id) ON DELETE CASCADE,
    FOREIGN KEY (channel_model_id) REFERENCES channel_models(id) ON DELETE CASCADE,
    UNIQUE(config_model_id, channel_model_id)
);

-- API Keys（明文存储，无配额限制）
CREATE TABLE IF NOT EXISTS api_keys (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    key TEXT UNIQUE NOT NULL,            -- 明文存储，格式: sk-xxxx
    name TEXT,                           -- 备注名称
    config_id INTEGER,                   -- 绑定的配置
    is_enabled INTEGER DEFAULT 1,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id),
    FOREIGN KEY (config_id) REFERENCES configs(id)
);

-- 请求日志（完整记录）
CREATE TABLE IF NOT EXISTS request_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    api_key_id INTEGER,
    channel_model_id INTEGER,            -- 实际使用的渠道模型
    model TEXT,                          -- 请求的虚拟模型名
    input_tokens INTEGER DEFAULT 0,
    output_tokens INTEGER DEFAULT 0,
    cache_read_tokens INTEGER DEFAULT 0,
    cache_write_tokens INTEGER DEFAULT 0,
    cost REAL DEFAULT 0,                 -- 本次费用（美元）
    latency_ms INTEGER,
    status TEXT,                         -- success/error
    error_message TEXT,
    request_body TEXT,                   -- 完整请求
    response_body TEXT,                  -- 完整响应
    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id),
    FOREIGN KEY (api_key_id) REFERENCES api_keys(id),
    FOREIGN KEY (channel_model_id) REFERENCES channel_models(id)
);

-- 索引
CREATE INDEX IF NOT EXISTS idx_users_oidc_sub ON users(oidc_sub);
CREATE INDEX IF NOT EXISTS idx_api_keys_key ON api_keys(key);
CREATE INDEX IF NOT EXISTS idx_request_logs_user_id ON request_logs(user_id);
CREATE INDEX IF NOT EXISTS idx_request_logs_created_at ON request_logs(created_at);
CREATE INDEX IF NOT EXISTS idx_channel_models_channel_id ON channel_models(channel_id);
CREATE INDEX IF NOT EXISTS idx_config_models_config_id ON config_models(config_id);
