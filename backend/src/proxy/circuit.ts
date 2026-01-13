// ============================================================================
// 内存熔断器
// ============================================================================

interface CircuitState {
  failures: number;
  lastFailure: number;
  state: 'closed' | 'open' | 'half-open';
}

const circuitStates = new Map<number, CircuitState>();

// 配置
const FAILURE_THRESHOLD = 3;      // 连续失败 3 次触发熔断
const RECOVERY_TIMEOUT = 30_000;  // 30 秒后进入半开状态

/**
 * 检查渠道是否可用
 */
export function isChannelAvailable(channelId: number): boolean {
  const state = circuitStates.get(channelId);

  if (!state || state.state === 'closed') {
    return true;
  }

  if (state.state === 'open') {
    // 检查是否可以进入半开状态
    if (Date.now() - state.lastFailure > RECOVERY_TIMEOUT) {
      state.state = 'half-open';
      return true;
    }
    return false;
  }

  // half-open 状态允许一个请求通过
  return true;
}

/**
 * 记录成功 - 重置熔断器
 */
export function recordSuccess(channelId: number): void {
  circuitStates.delete(channelId);
}

/**
 * 记录失败 - 可能触发熔断
 */
export function recordFailure(channelId: number): void {
  const state = circuitStates.get(channelId) || {
    failures: 0,
    lastFailure: 0,
    state: 'closed' as const,
  };

  state.failures++;
  state.lastFailure = Date.now();

  if (state.failures >= FAILURE_THRESHOLD) {
    state.state = 'open';
  }

  circuitStates.set(channelId, state);
}

/**
 * 获取熔断器状态（用于调试）
 */
export function getCircuitState(channelId: number): CircuitState | undefined {
  return circuitStates.get(channelId);
}

/**
 * 重置所有熔断器（用于测试）
 */
export function resetAllCircuits(): void {
  circuitStates.clear();
}
