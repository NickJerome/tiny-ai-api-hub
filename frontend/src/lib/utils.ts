import { type ClassValue, clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/**
 * 解析时间值为 Date 对象
 */
function parseDate(value: string | number | null | undefined): Date | null {
  if (!value) return null;
  
  let date: Date;
  if (typeof value === 'number') {
    date = new Date(value);
  } else if (typeof value === 'string') {
    // 尝试解析为数字时间戳（D1 返回的是字符串格式的时间戳）
    const numValue = parseInt(value, 10);
    if (!isNaN(numValue) && numValue > 1000000000000) {
      // 看起来是毫秒时间戳
      date = new Date(numValue);
    } else if (!isNaN(numValue) && numValue > 1000000000) {
      // 看起来是秒时间戳
      date = new Date(numValue * 1000);
    } else {
      // 尝试解析为 ISO 字符串
      date = new Date(value);
    }
  } else {
    return null;
  }
  
  if (isNaN(date.getTime())) return null;
  return date;
}

/**
 * 格式化日期 - 兼容 timestamp 和字符串格式
 */
export function formatDate(value: string | number | null | undefined): string {
  const date = parseDate(value);
  if (!date) return '-';
  return date.toLocaleDateString();
}

/**
 * 格式化日期时间 - 兼容 timestamp 和字符串格式
 */
export function formatDateTime(value: string | number | null | undefined): string {
  const date = parseDate(value);
  if (!date) return '-';
  return date.toLocaleString();
}

/**
 * 格式化相对时间
 */
export function formatRelativeTime(value: string | number | null | undefined): string {
  const date = parseDate(value);
  if (!date) return '-';
  
  const now = new Date();
  const diff = now.getTime() - date.getTime();
  const seconds = Math.floor(diff / 1000);
  const minutes = Math.floor(seconds / 60);
  const hours = Math.floor(minutes / 60);
  const days = Math.floor(hours / 24);

  if (days > 7) return date.toLocaleDateString();
  if (days > 0) return `${days}天前`;
  if (hours > 0) return `${hours}小时前`;
  if (minutes > 0) return `${minutes}分钟前`;
  return '刚刚';
}
