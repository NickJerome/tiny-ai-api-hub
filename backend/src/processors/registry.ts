import type { Processor, ProcessorConfig } from '../core/types';
import { thinkingTagsProcessor } from './thinkingTags';
import { cacheHintsProcessor } from './cacheHints';
import { systemToInputProcessor } from './systemToInput';
import { toolArgsFixProcessor } from './toolArgsFix';

// ============================================================================
// 处理器注册表
// ============================================================================

const processors: Map<string, Processor> = new Map();

// 注册内置处理器
processors.set('thinkingTags', thinkingTagsProcessor);
processors.set('cacheHints', cacheHintsProcessor);
processors.set('systemToInput', systemToInputProcessor);
processors.set('toolArgsFix', toolArgsFixProcessor);

/**
 * 获取处理器
 */
export function getProcessor(name: string): Processor | undefined {
  return processors.get(name);
}

/**
 * 解析处理器配置
 */
export function parseProcessorConfig(config: ProcessorConfig): { name: string; config: Record<string, unknown> } {
  if (typeof config === 'string') {
    return { name: config, config: {} };
  }
  return { name: config.name, config: config.config || {} };
}

/**
 * 获取处理器列表
 */
export function getProcessors(configs: ProcessorConfig[]): { processor: Processor; config: Record<string, unknown> }[] {
  const result: { processor: Processor; config: Record<string, unknown> }[] = [];
  
  for (const cfg of configs) {
    const { name, config } = parseProcessorConfig(cfg);
    const processor = getProcessor(name);
    if (processor) {
      result.push({ processor, config });
    } else {
      console.warn(`Processor not found: ${name}`);
    }
  }
  
  return result;
}
