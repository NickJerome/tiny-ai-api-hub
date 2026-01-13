import type { Processor, ProcessorContext, UnifiedRequest, UnifiedStreamChunk, UnifiedResponse, ContentBlock } from '../core/types';

/**
 * Thinking Tags 处理器
 * 基于统一格式处理 thinking 内容
 * 
 * 功能：
 * 1. 将 thinking 类型的 content block 转换为带标签的 text 类型
 * 2. 处理流式响应中的 thinking_delta，转换为 text_delta
 */

interface ThinkingTagsConfig {
  startTag?: string;
  endTag?: string;
}

interface ThinkingTagsState {
  initialized?: boolean;
  isInThinking?: boolean;      // 当前是否在 thinking 块中
  hasSentStartTag?: boolean;   // 是否已发送开始标签
  hasSentEndTag?: boolean;     // 是否已发送结束标签
}

const DEFAULTS: ThinkingTagsConfig = {
  startTag: '<think>',
  endTag: '</think>',
};

export const thinkingTagsProcessor: Processor = {
  name: 'thinkingTags',

  processRequest(request: UnifiedRequest, ctx: ProcessorContext): UnifiedRequest {
    // 请求处理：不做修改
    return request;
  },

  processStream(chunk: UnifiedStreamChunk, ctx: ProcessorContext): UnifiedStreamChunk[] {
    const config = { ...DEFAULTS, ...ctx.config } as ThinkingTagsConfig;
    const state = ctx.state as ThinkingTagsState;

    // 初始化状态
    if (!state.initialized) {
      state.initialized = true;
      state.isInThinking = false;
      state.hasSentStartTag = false;
      state.hasSentEndTag = false;
    }

    const results: UnifiedStreamChunk[] = [];

    switch (chunk.type) {
      case 'content_block_start':
        if (chunk.contentBlock?.type === 'thinking') {
          // thinking 块开始
          state.isInThinking = true;
          state.hasSentStartTag = true;
          state.hasSentEndTag = false;
          
          // 转换为 text 类型的 content_block_start（空内容）
          results.push({
            ...chunk,
            contentBlock: {
              type: 'text',
              text: '',
            },
          });
          
          // 发送开始标签作为 text_delta（这样 OpenAI 转换器才能正确处理）
          results.push({
            type: 'content_block_delta',
            index: chunk.index ?? 0,
            delta: { type: 'text_delta', text: config.startTag + '\n' },
          });
        } else {
          // 非 thinking 块，如果之前在 thinking 中，先发送结束标签
          if (state.isInThinking && !state.hasSentEndTag) {
            state.hasSentEndTag = true;
            state.isInThinking = false;
            
            // 发送结束标签作为 text delta
            results.push({
              type: 'content_block_delta',
              index: (chunk.index ?? 0) - 1,
              delta: { type: 'text_delta', text: '\n' + config.endTag + '\n' },
            });
          }
          results.push(chunk);
        }
        break;

      case 'content_block_delta':
        if (chunk.delta?.type === 'thinking_delta') {
          // 将 thinking_delta 转换为 text_delta
          results.push({
            ...chunk,
            delta: {
              type: 'text_delta',
              text: chunk.delta.thinking || '',
            },
          });
        } else if (chunk.delta?.type === 'text_delta') {
          // 普通文本，如果之前在 thinking 中，先发送结束标签
          if (state.isInThinking && !state.hasSentEndTag) {
            state.hasSentEndTag = true;
            state.isInThinking = false;
            
            // 在文本前添加结束标签
            results.push({
              ...chunk,
              delta: {
                type: 'text_delta',
                text: '\n' + config.endTag + '\n' + (chunk.delta.text || ''),
              },
            });
          } else {
            results.push(chunk);
          }
        } else {
          // 其他类型（如 tool_use_delta），如果之前在 thinking 中，先发送结束标签
          if (state.isInThinking && !state.hasSentEndTag) {
            state.hasSentEndTag = true;
            state.isInThinking = false;
            
            results.push({
              type: 'content_block_delta',
              index: chunk.index,
              delta: { type: 'text_delta', text: '\n' + config.endTag + '\n' },
            });
          }
          results.push(chunk);
        }
        break;

      case 'content_block_stop':
        if (state.isInThinking && !state.hasSentEndTag) {
          // thinking 块结束，发送结束标签
          state.hasSentEndTag = true;
          state.isInThinking = false;
          
          results.push({
            type: 'content_block_delta',
            index: chunk.index,
            delta: { type: 'text_delta', text: '\n' + config.endTag },
          });
        }
        results.push(chunk);
        break;

      case 'message_delta':
        // 消息结束前，确保 thinking 已关闭
        if (state.isInThinking && !state.hasSentEndTag) {
          state.hasSentEndTag = true;
          state.isInThinking = false;
          
          results.push({
            type: 'content_block_delta',
            index: 0,
            delta: { type: 'text_delta', text: '\n' + config.endTag },
          });
        }
        results.push(chunk);
        break;

      default:
        results.push(chunk);
        break;
    }

    return results;
  },

  processNonStream(response: UnifiedResponse, ctx: ProcessorContext): UnifiedResponse {
    const config = { ...DEFAULTS, ...ctx.config } as ThinkingTagsConfig;

    // 处理 content 数组，将 thinking 类型转换为 text 类型
    const newContent: ContentBlock[] = [];
    let hasThinking = false;

    for (const block of response.content) {
      if (block.type === 'thinking') {
        hasThinking = true;
        // 将 thinking 转换为带标签的 text
        newContent.push({
          type: 'text',
          text: config.startTag + '\n' + block.thinking + '\n' + config.endTag + '\n',
        });
      } else {
        newContent.push(block);
      }
    }

    if (!hasThinking) {
      return response;
    }

    return {
      ...response,
      content: newContent,
    };
  },
};
