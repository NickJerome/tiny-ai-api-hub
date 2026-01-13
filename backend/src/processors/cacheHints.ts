import type { Processor, ProcessorContext, UnifiedRequest } from '../core/types';

/**
 * Cache Hints 预处理器
 *
 * 为 Anthropic API 请求自动添加 cache 控制标记
 * 这是一个请求预处理器，在发送到渠道之前修改 UnifiedRequest
 *
 * 配置示例:
 * ```json
 * {
 *   "name": "cacheHints",
 *   "config": {
 *     "system": true,        // 缓存 system prompt
 *     "tools": true,         // 缓存 tools 定义
 *     "userMessages": 2      // 缓存倒数 2 条 user 消息
 *   }
 * }
 * ```
 *
 * 简化配置（全部启用默认设置）:
 * ```json
 * {
 *   "name": "cacheHints",
 *   "config": {
 *     "all": true
 *   }
 * }
 * ```
 */

interface CacheHintsConfig {
  /** 是否缓存 system prompt */
  system?: boolean;
  /** 是否缓存 tools */
  tools?: boolean;
  /** 缓存倒数 N 条 user 消息，默认 2 */
  userMessages?: number | boolean;
  /** 快捷配置：启用所有默认缓存 */
  all?: boolean;
}

export const cacheHintsProcessor: Processor = {
  name: 'cacheHints',

  /**
   * 请求预处理：为统一请求添加 cache_hints
   */
  processRequest(request: UnifiedRequest, ctx: ProcessorContext): UnifiedRequest {
    const config = ctx.config as CacheHintsConfig;

    // 如果配置为空，不做任何处理
    if (!config || Object.keys(config).length === 0) {
      return request;
    }

    // 构建 cache_hints
    const cacheHints: NonNullable<UnifiedRequest['cache_hints']> = {};
    const ephemeral = { type: 'ephemeral' as const };

    // 快捷配置：启用所有
    if (config.all) {
      cacheHints.system = ephemeral;
      cacheHints.tools = ephemeral;
      cacheHints.user_messages = {
        count: 2,
        cache: ephemeral,
      };
    } else {
      // 分别配置
      if (config.system) {
        cacheHints.system = ephemeral;
      }

      if (config.tools) {
        cacheHints.tools = ephemeral;
      }

      if (config.userMessages) {
        const count = typeof config.userMessages === 'boolean' ? 2 : config.userMessages;
        cacheHints.user_messages = {
          count,
          cache: ephemeral,
        };
      }
    }

    // 只有在有配置时才设置 cache_hints
    if (Object.keys(cacheHints).length > 0) {
      request.cache_hints = {
        ...request.cache_hints,
        ...cacheHints,
      };
    }

    return request;
  },
};
