import type { Processor, ProcessorContext, UnifiedRequest, UnifiedResponse, UnifiedStreamChunk, ContentBlock } from '../core/types';

// ============================================================================
// 工具参数修复处理器
// ============================================================================

/**
 * 工具参数修复配置
 */
interface ToolArgsFixConfig {
  /** 修复规则列表 */
  rules?: FixRule[];
}

/**
 * 修复规则
 */
interface FixRule {
  /** 工具名称 (支持通配符 * 匹配所有) */
  tool?: string;
  /** 参数名称 */
  param: string;
  /** 修复类型 */
  fix: 'min' | 'max' | 'default' | 'remove';
  /** 修复值 (min/max/default 时使用) */
  value?: number;
  /** 条件 (可选，默认检查 <= 0) */
  condition?: 'lte_zero' | 'lt_zero' | 'eq_zero' | 'undefined';
}

/**
 * 工具参数修复状态
 */
interface ToolArgsFixState {
  /** 当前工具名称 (用于流式响应中跨 chunk 追踪) */
  currentToolName?: string;
  /** 当前工具索引 -> 工具名称映射 */
  toolNameMap?: Map<number, string>;
  /** 当前工具索引 -> 累积的参数 JSON */
  toolArgsBuffer?: Map<number, string>;
}

/**
 * 默认修复规则
 */
const DEFAULT_RULES: FixRule[] = [
  // 修复 Read 工具的 limit 参数
  {
    tool: 'Read',
    param: 'limit',
    fix: 'remove',
    condition: 'lte_zero',
  },
  // 修复 Read 工具的 offset 参数
  {
    tool: 'Read',
    param: 'offset',
    fix: 'remove',
    condition: 'lt_zero',
  },
  // 通用规则：任何工具的 limit 参数如果 <= 0 则移除
  {
    tool: '*',
    param: 'limit',
    fix: 'remove',
    condition: 'lte_zero',
  },
];

/**
 * 检查条件是否满足
 */
function checkCondition(value: unknown, condition: FixRule['condition']): boolean {
  if (condition === 'undefined') {
    return value === undefined || value === null;
  }
  
  if (typeof value !== 'number') {
    return false;
  }
  
  switch (condition) {
    case 'lte_zero':
      return value <= 0;
    case 'lt_zero':
      return value < 0;
    case 'eq_zero':
      return value === 0;
    default:
      return value <= 0; // 默认检查 <= 0
  }
}

/**
 * 应用修复规则
 */
function applyFix(args: Record<string, unknown>, rule: FixRule): Record<string, unknown> {
  const value = args[rule.param];
  
  if (!checkCondition(value, rule.condition)) {
    return args;
  }
  
  const newArgs = { ...args };
  
  switch (rule.fix) {
    case 'remove':
      delete newArgs[rule.param];
      break;
    case 'min':
      newArgs[rule.param] = Math.max(value as number, rule.value ?? 1);
      break;
    case 'max':
      newArgs[rule.param] = Math.min(value as number, rule.value ?? 0);
      break;
    case 'default':
      newArgs[rule.param] = rule.value ?? 1;
      break;
  }
  
  return newArgs;
}

/**
 * 修复工具调用参数
 */
function fixToolArgs(
  toolName: string,
  args: Record<string, unknown>,
  rules: FixRule[]
): Record<string, unknown> {
  let fixedArgs = { ...args };
  
  for (const rule of rules) {
    // 检查工具名称是否匹配
    if (rule.tool && rule.tool !== '*' && rule.tool !== toolName) {
      continue;
    }
    
    // 检查参数是否存在
    if (!(rule.param in fixedArgs)) {
      continue;
    }
    
    fixedArgs = applyFix(fixedArgs, rule);
  }
  
  return fixedArgs;
}

/**
 * 修复内容块中的工具调用
 */
function fixContentBlocks(blocks: ContentBlock[], rules: FixRule[]): ContentBlock[] {
  return blocks.map(block => {
    if (block.type === 'tool_use') {
      const fixedInput = fixToolArgs(block.name, block.input, rules);
      return {
        ...block,
        input: fixedInput,
      };
    }
    return block;
  });
}

/**
 * 工具参数修复处理器
 * 
 * 基于统一格式处理工具调用参数
 * 
 * 用于修复模型返回的工具调用参数中的无效值，例如：
 * - limit: 0 -> 移除 (Cursor 要求 limit >= 1)
 * - offset: -1 -> 移除
 * 
 * 配置示例：
 * {
 *   name: 'toolArgsFix',
 *   config: {
 *     rules: [
 *       { tool: 'Read', param: 'limit', fix: 'remove', condition: 'lte_zero' },
 *       { tool: '*', param: 'limit', fix: 'min', value: 1, condition: 'lte_zero' },
 *     ]
 *   }
 * }
 */
export const toolArgsFixProcessor: Processor = {
  name: 'toolArgsFix',

  /**
   * 处理流式响应（统一格式）
   */
  processStream(chunk: UnifiedStreamChunk, ctx: ProcessorContext): UnifiedStreamChunk[] {
    const config = ctx.config as ToolArgsFixConfig;
    const rules = config.rules || DEFAULT_RULES;
    const state = ctx.state as ToolArgsFixState;

    // 初始化状态
    if (!state.toolNameMap) {
      state.toolNameMap = new Map();
      state.toolArgsBuffer = new Map();
    }

    switch (chunk.type) {
      case 'content_block_start':
        if (chunk.contentBlock?.type === 'tool_use') {
          // 记录工具名称
          const index = chunk.index ?? 0;
          state.toolNameMap.set(index, chunk.contentBlock.name);
          state.toolArgsBuffer!.set(index, '');
        }
        return [chunk];

      case 'content_block_delta':
        if (chunk.delta?.type === 'tool_use_delta') {
          const index = chunk.index ?? 0;
          const partialJson = chunk.delta.partialJson || '';
          
          // 累积 JSON 片段
          const currentBuffer = state.toolArgsBuffer!.get(index) || '';
          state.toolArgsBuffer!.set(index, currentBuffer + partialJson);
          
          // 尝试解析完整的 JSON
          const fullJson = state.toolArgsBuffer!.get(index)!;
          try {
            const args = JSON.parse(fullJson);
            if (typeof args === 'object' && args !== null) {
              const toolName = state.toolNameMap!.get(index) || '';
              const fixedArgs = fixToolArgs(toolName, args, rules);
              
              if (JSON.stringify(args) !== JSON.stringify(fixedArgs)) {
                // 参数被修复，需要重新发送完整的修复后 JSON
                // 清空缓冲区并发送修复后的 JSON
                state.toolArgsBuffer!.set(index, JSON.stringify(fixedArgs));
                
                return [{
                  ...chunk,
                  delta: {
                    type: 'tool_use_delta',
                    partialJson: JSON.stringify(fixedArgs).slice(currentBuffer.length),
                  },
                }];
              }
            }
          } catch {
            // JSON 不完整，继续累积
          }
        }
        return [chunk];

      case 'content_block_stop':
        // 清理该索引的缓冲区
        if (chunk.index !== undefined) {
          state.toolNameMap!.delete(chunk.index);
          state.toolArgsBuffer!.delete(chunk.index);
        }
        return [chunk];

      default:
        return [chunk];
    }
  },

  /**
   * 处理非流式响应（统一格式）
   */
  processNonStream(response: UnifiedResponse, ctx: ProcessorContext): UnifiedResponse {
    const config = ctx.config as ToolArgsFixConfig;
    const rules = config.rules || DEFAULT_RULES;
    
    // 修复 content 中的工具调用
    const fixedContent = fixContentBlocks(response.content, rules);
    
    if (JSON.stringify(response.content) !== JSON.stringify(fixedContent)) {
      return {
        ...response,
        content: fixedContent,
      };
    }
    
    return response;
  },
};
