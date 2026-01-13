import type { ProtocolConverter } from '../core/types';
import { openaiConverter } from './openai';
import { anthropicConverter } from './anthropic';
import { geminiConverter } from './gemini';
import { openaiResponsesConverter } from './openai-responses';

/** 协议注册表 */
const converters = new Map<string, ProtocolConverter>();

// 注册内置协议转换器
converters.set('openai', openaiConverter);
converters.set('anthropic', anthropicConverter);
converters.set('gemini', geminiConverter);
converters.set('openai-responses', openaiResponsesConverter);

/** 获取协议转换器 */
export function getConverter(name: string): ProtocolConverter | undefined {
  return converters.get(name);
}

/** 注册协议转换器 */
export function registerConverter(converter: ProtocolConverter): void {
  converters.set(converter.name, converter);
}

/** 获取所有协议名称 */
export function getConverterNames(): string[] {
  return Array.from(converters.keys());
}

export { openaiConverter, anthropicConverter, geminiConverter, openaiResponsesConverter };
