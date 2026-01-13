import type { Processor, ProcessorContext, UnifiedRequest } from '../core/types';

/**
 * System To Input 处理器
 * 将 systemPrompt (instructions) 转换为 input 中的消息
 * 用于绕过某些 OpenAI Responses API 渠道对 instructions 的验证
 */

interface SystemToInputConfig {
  // 转换模式：
  // - 'developer': 将系统提示词作为 developer 消息插入（默认，OpenAI 推荐）
  // - 'user': 将系统提示词作为 user 消息插入
  // - 'system': 将系统提示词作为 system 消息插入
  // - 'prefix': 将系统提示词作为第一条 user 消息的前缀
  mode?: 'developer' | 'user' | 'system' | 'prefix';
  // 是否保留原始 instructions（默认 false，即删除）
  keepInstructions?: boolean;
  // user 模式下的前缀标记
  userPrefix?: string;
  // user 模式下的后缀标记
  userSuffix?: string;
}

const DEFAULTS: SystemToInputConfig = {
  mode: 'developer',
  keepInstructions: false,
  userPrefix: '[System Instructions]\n',
  userSuffix: '\n[End Instructions]',
};

export const systemToInputProcessor: Processor = {
  name: 'systemToInput',

  processRequest(request: UnifiedRequest, ctx: ProcessorContext): UnifiedRequest {
    const config = { ...DEFAULTS, ...ctx.config } as SystemToInputConfig;
    
    // 如果没有 systemPrompt，直接返回
    if (!request.systemPrompt) {
      return request;
    }

    let newMessages = [...request.messages];

    switch (config.mode) {
      case 'developer':
        // 作为 developer message 插入到开头（OpenAI 推荐的新角色）
        newMessages = [
          { role: 'developer' as any, content: request.systemPrompt },
          ...newMessages,
        ];
        break;

      case 'system':
        // 作为 system message 插入到开头
        newMessages = [
          { role: 'system' as const, content: request.systemPrompt },
          ...newMessages,
        ];
        break;

      case 'prefix':
        // 作为第一条 user 消息的前缀
        const firstUserIndex = newMessages.findIndex(m => m.role === 'user');
        if (firstUserIndex >= 0) {
          const firstUser = newMessages[firstUserIndex];
          const originalContent = typeof firstUser.content === 'string' 
            ? firstUser.content 
            : firstUser.content.map(b => b.type === 'text' ? b.text : '').join('');
          newMessages[firstUserIndex] = {
            ...firstUser,
            content: `${config.userPrefix}${request.systemPrompt}${config.userSuffix}\n\n${originalContent}`,
          };
        } else {
          // 没有 user 消息，作为新的 user 消息插入
          newMessages = [
            { role: 'user' as const, content: `${config.userPrefix}${request.systemPrompt}${config.userSuffix}` },
            ...newMessages,
          ];
        }
        break;

      case 'user':
      default:
        // 作为 user message 插入到开头
        newMessages = [
          { role: 'user' as const, content: `${config.userPrefix}${request.systemPrompt}${config.userSuffix}` },
          ...newMessages,
        ];
        break;
    }

    // 根据配置决定是否保留 systemPrompt
    return {
      ...request,
      messages: newMessages,
      systemPrompt: config.keepInstructions ? request.systemPrompt : undefined,
    };
  },

  // 流式响应不需要处理
  processStream(chunk: unknown, ctx: ProcessorContext): unknown[] {
    return [chunk];
  },

  // 非流式响应不需要处理
  processNonStream(response: unknown, ctx: ProcessorContext): unknown {
    return response;
  },
};
