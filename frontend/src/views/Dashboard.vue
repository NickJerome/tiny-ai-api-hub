<script setup lang="ts">
import { ref, onMounted } from 'vue';
import { api, type DashboardStats } from '@/api/client';
import { formatRelativeTime } from '@/lib/utils';
import { Activity, DollarSign, Zap, Database } from 'lucide-vue-next';
const loading = ref(true);
const stats = ref<DashboardStats | null>(null);
const error = ref<string | null>(null);

onMounted(async () => {
  try {
    stats.value = await api.get<DashboardStats>('/admin/dashboard');
  } catch (e) {
    error.value = e instanceof Error ? e.message : '加载失败';
  } finally {
    loading.value = false;
  }
});

const formatCost = (cost: number) => {
  return `$${cost.toFixed(4)}`;
};

const formatTokens = (tokens: number) => {
  if (tokens >= 1000000) return `${(tokens / 1000000).toFixed(1)}M`;
  if (tokens >= 1000) return `${(tokens / 1000).toFixed(1)}K`;
  return tokens.toString();
};

const formatTime = (dateVal: string | number) => {
  return formatRelativeTime(dateVal);
};

const quotaPercentage = () => {
  if (!stats.value || stats.value.dailyQuota === 0) return 0;
  return Math.min(100, (stats.value.dailyUsed / stats.value.dailyQuota) * 100);
};

// 计算缓存命中率
const getCacheHitRate = (log: { inputTokens: number; cacheReadTokens?: number }) => {
  const cacheRead = log.cacheReadTokens || 0;
  const totalInput = log.inputTokens + cacheRead;
  if (totalInput === 0) return '0%';
  const hitRate = (cacheRead / totalInput) * 100;
  return `${hitRate.toFixed(1)}%`;
};
</script>

<template>
  <div>
    <h1 class="text-2xl font-bold mb-6">仪表盘</h1>

    <div v-if="loading" class="flex items-center justify-center py-12">
      <div class="animate-spin rounded-full h-8 w-8 border-b-2 border-primary"></div>
    </div>

    <div v-else-if="error" class="bg-destructive/10 text-destructive p-4 rounded-lg">
      {{ error }}
    </div>

    <div v-else-if="stats">
      <!-- Stats cards -->
      <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        <!-- Daily quota -->
        <div class="bg-card rounded-lg border p-4">
          <div class="flex items-center justify-between mb-2">
            <span class="text-sm text-muted-foreground">今日配额</span>
            <DollarSign class="h-4 w-4 text-muted-foreground" />
          </div>
          <div class="text-2xl font-bold">
            {{ formatCost(stats.dailyUsed) }} / {{ formatCost(stats.dailyQuota) }}
          </div>
          <div class="mt-2 h-2 bg-muted rounded-full overflow-hidden">
            <div
              class="h-full bg-primary transition-all"
              :style="{ width: `${quotaPercentage()}%` }"
            />
          </div>
        </div>

        <!-- Total requests -->
        <div class="bg-card rounded-lg border p-4">
          <div class="flex items-center justify-between mb-2">
            <span class="text-sm text-muted-foreground">总请求数</span>
            <Activity class="h-4 w-4 text-muted-foreground" />
          </div>
          <div class="text-2xl font-bold">{{ stats.totalRequests.toLocaleString() }}</div>
        </div>

        <!-- Total tokens -->
        <div class="bg-card rounded-lg border p-4">
          <div class="flex items-center justify-between mb-2">
            <span class="text-sm text-muted-foreground">总 Token 数</span>
            <Zap class="h-4 w-4 text-muted-foreground" />
          </div>
          <div class="text-2xl font-bold">{{ formatTokens(stats.totalTokens) }}</div>
        </div>

        <!-- Total cost -->
        <div class="bg-card rounded-lg border p-4">
          <div class="flex items-center justify-between mb-2">
            <span class="text-sm text-muted-foreground">总费用</span>
            <DollarSign class="h-4 w-4 text-muted-foreground" />
          </div>
          <div class="text-2xl font-bold">{{ formatCost(stats.totalCost) }}</div>
        </div>
      </div>

      <!-- Model Stats -->
      <div class="bg-card rounded-lg border mb-6">
        <div class="p-4 border-b flex items-center gap-2">
          <Database class="h-4 w-4" />
          <h2 class="font-semibold">模型统计</h2>
        </div>
        <div class="overflow-x-auto">
          <table class="w-full">
            <thead>
              <tr class="border-b bg-muted/50">
                <th class="text-left p-3 text-sm font-medium text-muted-foreground">模型</th>
                <th class="text-right p-3 text-sm font-medium text-muted-foreground">请求数</th>
                <th class="text-right p-3 text-sm font-medium text-muted-foreground">输入</th>
                <th class="text-right p-3 text-sm font-medium text-muted-foreground">输出</th>
                <th class="text-right p-3 text-sm font-medium text-muted-foreground">缓存读取</th>
                <th class="text-right p-3 text-sm font-medium text-muted-foreground">缓存写入</th>
                <th class="text-right p-3 text-sm font-medium text-muted-foreground">费用</th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="model in stats.modelStats"
                :key="model.model"
                class="border-b last:border-0 hover:bg-muted/50"
              >
                <td class="p-3 text-sm font-mono">{{ model.model }}</td>
                <td class="p-3 text-sm text-right">{{ model.requests.toLocaleString() }}</td>
                <td class="p-3 text-sm text-right">{{ formatTokens(model.inputTokens) }}</td>
                <td class="p-3 text-sm text-right">{{ formatTokens(model.outputTokens) }}</td>
                <td class="p-3 text-sm text-right text-green-600 dark:text-green-400">{{ formatTokens(model.cacheReadTokens) }}</td>
                <td class="p-3 text-sm text-right text-blue-600 dark:text-blue-400">{{ formatTokens(model.cacheWriteTokens) }}</td>
                <td class="p-3 text-sm text-right font-medium">{{ formatCost(model.cost) }}</td>
              </tr>
              <tr v-if="stats.modelStats.length === 0">
                <td colspan="7" class="p-8 text-center text-muted-foreground">
                  暂无模型统计
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <!-- Recent requests -->
      <div class="bg-card rounded-lg border">
        <div class="p-4 border-b">
          <h2 class="font-semibold">最近请求</h2>
        </div>
        <div class="overflow-x-auto">
          <table class="w-full">
            <thead>
              <tr class="border-b bg-muted/50">
                <th class="text-left p-3 text-sm font-medium text-muted-foreground">模型</th>
                <th class="text-left p-3 text-sm font-medium text-muted-foreground">输入/输出</th>
                <th class="text-left p-3 text-sm font-medium text-muted-foreground">缓存读/写</th>
                <th class="text-left p-3 text-sm font-medium text-muted-foreground">命中率</th>
                <th class="text-left p-3 text-sm font-medium text-muted-foreground">费用</th>
                <th class="text-left p-3 text-sm font-medium text-muted-foreground">延迟</th>
                <th class="text-left p-3 text-sm font-medium text-muted-foreground">状态</th>
                <th class="text-left p-3 text-sm font-medium text-muted-foreground">时间</th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="log in stats.recentRequests"
                :key="log.id"
                class="border-b last:border-0 hover:bg-muted/50"
              >
                <td class="p-3 text-sm font-mono">{{ log.model }}</td>
                <td class="p-3 text-sm">
                  {{ formatTokens(log.inputTokens) }} / {{ formatTokens(log.outputTokens) }}
                </td>
                <td class="p-3 text-sm">
                  <span class="text-green-600 dark:text-green-400">{{ formatTokens(log.cacheReadTokens || 0) }}</span>
                  /
                  <span class="text-blue-600 dark:text-blue-400">{{ formatTokens(log.cacheWriteTokens || 0) }}</span>
                </td>
                <td class="p-3 text-sm text-muted-foreground">{{ getCacheHitRate(log) }}</td>
                <td class="p-3 text-sm">{{ formatCost(log.cost) }}</td>
                <td class="p-3 text-sm">{{ log.latencyMs }}ms</td>
                <td class="p-3">
                  <span
                    :class="[
                      'inline-flex items-center px-2 py-0.5 rounded text-xs font-medium',
                      log.status === 'success'
                        ? 'bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-200'
                        : 'bg-red-100 text-red-800 dark:bg-red-900 dark:text-red-200',
                    ]"
                  >
                    {{ log.status === 'success' ? '成功' : '失败' }}
                  </span>
                </td>
                <td class="p-3 text-sm text-muted-foreground">{{ formatTime(log.createdAt) }}</td>
              </tr>
              <tr v-if="stats.recentRequests.length === 0">
                <td colspan="8" class="p-8 text-center text-muted-foreground">
                  暂无请求记录
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </div>
  </div>
</template>
