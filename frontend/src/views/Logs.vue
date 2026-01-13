<script setup lang="ts">
import { ref, onMounted, computed } from 'vue';
import { api, type RequestLog } from '@/api/client';
import { formatDateTime } from '@/lib/utils';
import { FileText, ChevronLeft, ChevronRight, X, Eye } from 'lucide-vue-next';

const loading = ref(true);
const logs = ref<RequestLog[]>([]);
const error = ref<string | null>(null);
const page = ref(0);
const pageSize = 50;
const hasMore = ref(true);

// 详情弹窗
const showDetail = ref(false);
const selectedLog = ref<RequestLog | null>(null);
const detailTab = ref<'original' | 'converted'>('original');

onMounted(async () => {
  await loadLogs();
});

async function loadLogs() {
  loading.value = true;
  try {
    const result = await api.get<RequestLog[]>(`/admin/logs?limit=${pageSize}&offset=${page.value * pageSize}`);
    logs.value = result;
    hasMore.value = result.length === pageSize;
  } catch (e) {
    error.value = e instanceof Error ? e.message : '加载失败';
  } finally {
    loading.value = false;
  }
}

function nextPage() {
  if (hasMore.value) {
    page.value++;
    loadLogs();
  }
}

function prevPage() {
  if (page.value > 0) {
    page.value--;
    loadLogs();
  }
}

function openDetail(log: RequestLog) {
  selectedLog.value = log;
  showDetail.value = true;
  detailTab.value = 'original';
}

function closeDetail() {
  showDetail.value = false;
  selectedLog.value = null;
}

const formatCost = (cost: number) => `$${cost.toFixed(6)}`;

const formatTokens = (tokens: number) => {
  if (tokens >= 1000000) return `${(tokens / 1000000).toFixed(1)}M`;
  if (tokens >= 1000) return `${(tokens / 1000).toFixed(1)}K`;
  return tokens.toString();
};

const formatTime = (dateVal: string | number) => {
  return formatDateTime(dateVal);
};

// 计算缓存命中率
const getCacheHitRate = (log: RequestLog) => {
  const totalInput = log.inputTokens + log.cacheReadTokens;
  if (totalInput === 0) return '0%';
  const hitRate = (log.cacheReadTokens / totalInput) * 100;
  return `${hitRate.toFixed(1)}%`;
};

// 格式化 JSON
const formatJson = (str: string | undefined) => {
  if (!str) return '-';
  try {
    return JSON.stringify(JSON.parse(str), null, 2);
  } catch {
    return str;
  }
};

// 解析后的详情数据
const parsedDetail = computed(() => {
  if (!selectedLog.value) return null;
  return {
    originalRequestHeaders: formatJson(selectedLog.value.originalRequestHeaders),
    originalRequestBody: formatJson(selectedLog.value.originalRequestBody),
    originalResponseHeaders: formatJson(selectedLog.value.originalResponseHeaders),
    originalResponseBody: formatJson(selectedLog.value.originalResponseBody),
    convertedRequestHeaders: formatJson(selectedLog.value.convertedRequestHeaders),
    convertedRequestBody: formatJson(selectedLog.value.convertedRequestBody),
    convertedResponseHeaders: formatJson(selectedLog.value.convertedResponseHeaders),
    convertedResponseBody: formatJson(selectedLog.value.convertedResponseBody),
  };
});
</script>

<template>
  <div>
    <div class="flex items-center gap-3 mb-6">
      <FileText class="h-6 w-6" />
      <h1 class="text-2xl font-bold">请求日志</h1>
    </div>

    <div v-if="loading" class="flex items-center justify-center py-12">
      <div class="animate-spin rounded-full h-8 w-8 border-b-2 border-primary"></div>
    </div>

    <div v-else-if="error" class="bg-destructive/10 text-destructive p-4 rounded-lg mb-4">
      {{ error }}
    </div>

    <div v-else>
      <div class="bg-card rounded-lg border overflow-hidden">
        <div class="overflow-x-auto">
          <table class="w-full">
            <thead>
              <tr class="border-b bg-muted/50">
                <th class="text-left p-3 text-sm font-medium text-muted-foreground">时间</th>
                <th class="text-left p-3 text-sm font-medium text-muted-foreground">模型</th>
                <th class="text-left p-3 text-sm font-medium text-muted-foreground">渠道</th>
                <th class="text-left p-3 text-sm font-medium text-muted-foreground">输入</th>
                <th class="text-left p-3 text-sm font-medium text-muted-foreground">输出</th>
                <th class="text-left p-3 text-sm font-medium text-muted-foreground">缓存读取</th>
                <th class="text-left p-3 text-sm font-medium text-muted-foreground">缓存写入</th>
                <th class="text-left p-3 text-sm font-medium text-muted-foreground">命中率</th>
                <th class="text-left p-3 text-sm font-medium text-muted-foreground">费用</th>
                <th class="text-left p-3 text-sm font-medium text-muted-foreground">延迟</th>
                <th class="text-left p-3 text-sm font-medium text-muted-foreground">状态</th>
                <th class="text-left p-3 text-sm font-medium text-muted-foreground">操作</th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="log in logs"
                :key="log.id"
                class="border-b last:border-0 hover:bg-muted/50"
              >
                <td class="p-3 text-sm text-muted-foreground whitespace-nowrap">
                  {{ formatTime(log.createdAt) }}
                </td>
                <td class="p-3 text-sm font-mono">{{ log.model }}</td>
                <td class="p-3 text-sm text-muted-foreground">{{ log.channelName || '-' }}</td>
                <td class="p-3 text-sm">{{ formatTokens(log.inputTokens) }}</td>
                <td class="p-3 text-sm">{{ formatTokens(log.outputTokens) }}</td>
                <td class="p-3 text-sm text-muted-foreground">{{ formatTokens(log.cacheReadTokens) }}</td>
                <td class="p-3 text-sm text-muted-foreground">{{ formatTokens(log.cacheWriteTokens) }}</td>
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
                <td class="p-3">
                  <button
                    class="p-1.5 hover:bg-muted rounded-md transition-colors"
                    @click="openDetail(log)"
                    title="查看详情"
                  >
                    <Eye class="h-4 w-4" />
                  </button>
                </td>
              </tr>
              <tr v-if="logs.length === 0">
                <td colspan="12" class="p-8 text-center text-muted-foreground">
                  暂无请求日志
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <!-- Pagination -->
      <div class="flex items-center justify-between mt-4">
        <span class="text-sm text-muted-foreground">
          第 {{ page + 1 }} 页
        </span>
        <div class="flex items-center gap-2">
          <button
            class="flex items-center gap-1 px-3 py-1.5 text-sm border rounded-md hover:bg-muted transition-colors disabled:opacity-50"
            :disabled="page === 0"
            @click="prevPage"
          >
            <ChevronLeft class="h-4 w-4" />
            上一页
          </button>
          <button
            class="flex items-center gap-1 px-3 py-1.5 text-sm border rounded-md hover:bg-muted transition-colors disabled:opacity-50"
            :disabled="!hasMore"
            @click="nextPage"
          >
            下一页
            <ChevronRight class="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>

    <!-- 详情弹窗 -->
    <div
      v-if="showDetail && selectedLog"
      class="fixed inset-0 bg-black/50 flex items-center justify-center z-50"
      @click.self="closeDetail"
    >
      <div class="bg-card rounded-lg border shadow-lg w-full max-w-5xl max-h-[90vh] overflow-hidden flex flex-col">
        <!-- Header -->
        <div class="flex items-center justify-between p-4 border-b">
          <h2 class="text-lg font-semibold">请求详情 #{{ selectedLog.id }}</h2>
          <button
            class="p-1.5 hover:bg-muted rounded-md transition-colors"
            @click="closeDetail"
          >
            <X class="h-5 w-5" />
          </button>
        </div>

        <!-- 基本信息 -->
        <div class="p-4 border-b bg-muted/30">
          <div class="grid grid-cols-2 md:grid-cols-4 gap-4 text-sm">
            <div>
              <span class="text-muted-foreground">模型：</span>
              <span class="font-mono">{{ selectedLog.model }}</span>
            </div>
            <div>
              <span class="text-muted-foreground">渠道：</span>
              <span>{{ selectedLog.channelName || '-' }}</span>
            </div>
            <div>
              <span class="text-muted-foreground">流式：</span>
              <span>{{ selectedLog.isStream ? '是' : '否' }}</span>
            </div>
            <div>
              <span class="text-muted-foreground">状态：</span>
              <span :class="selectedLog.status === 'success' ? 'text-green-600' : 'text-red-600'">
                {{ selectedLog.status === 'success' ? '成功' : '失败' }}
              </span>
            </div>
            <div>
              <span class="text-muted-foreground">输入 Token：</span>
              <span>{{ selectedLog.inputTokens }}</span>
            </div>
            <div>
              <span class="text-muted-foreground">输出 Token：</span>
              <span>{{ selectedLog.outputTokens }}</span>
            </div>
            <div>
              <span class="text-muted-foreground">缓存读取：</span>
              <span>{{ selectedLog.cacheReadTokens }}</span>
            </div>
            <div>
              <span class="text-muted-foreground">缓存写入：</span>
              <span>{{ selectedLog.cacheWriteTokens }}</span>
            </div>
            <div>
              <span class="text-muted-foreground">费用：</span>
              <span>{{ formatCost(selectedLog.cost) }}</span>
            </div>
            <div>
              <span class="text-muted-foreground">总延迟：</span>
              <span>{{ selectedLog.latencyMs }}ms</span>
            </div>
            <div>
              <span class="text-muted-foreground">首字节延迟：</span>
              <span>{{ selectedLog.ttfbMs || '-' }}ms</span>
            </div>
            <div>
              <span class="text-muted-foreground">时间：</span>
              <span>{{ formatTime(selectedLog.createdAt) }}</span>
            </div>
          </div>
          <div v-if="selectedLog.errorMessage" class="mt-2 text-sm text-red-600">
            <span class="text-muted-foreground">错误：</span>
            {{ selectedLog.errorMessage }}
          </div>
        </div>

        <!-- Tab 切换 -->
        <div class="flex border-b">
          <button
            :class="[
              'px-4 py-2 text-sm font-medium border-b-2 transition-colors',
              detailTab === 'original'
                ? 'border-primary text-primary'
                : 'border-transparent text-muted-foreground hover:text-foreground',
            ]"
            @click="detailTab = 'original'"
          >
            原始请求/响应
          </button>
          <button
            :class="[
              'px-4 py-2 text-sm font-medium border-b-2 transition-colors',
              detailTab === 'converted'
                ? 'border-primary text-primary'
                : 'border-transparent text-muted-foreground hover:text-foreground',
            ]"
            @click="detailTab = 'converted'"
          >
            转换后请求/响应
          </button>
        </div>

        <!-- 内容区域 -->
        <div class="flex-1 overflow-auto p-4">
          <div v-if="detailTab === 'original'" class="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <!-- 原始请求 -->
            <div>
              <h3 class="text-sm font-medium mb-2">请求头</h3>
              <pre class="bg-muted p-3 rounded-md text-xs overflow-auto max-h-40">{{ parsedDetail?.originalRequestHeaders }}</pre>
              <h3 class="text-sm font-medium mt-4 mb-2">请求体</h3>
              <pre class="bg-muted p-3 rounded-md text-xs overflow-auto max-h-60">{{ parsedDetail?.originalRequestBody }}</pre>
            </div>
            <!-- 原始响应 -->
            <div>
              <h3 class="text-sm font-medium mb-2">响应头</h3>
              <pre class="bg-muted p-3 rounded-md text-xs overflow-auto max-h-40">{{ parsedDetail?.originalResponseHeaders }}</pre>
              <h3 class="text-sm font-medium mt-4 mb-2">响应体</h3>
              <pre class="bg-muted p-3 rounded-md text-xs overflow-auto max-h-60">{{ parsedDetail?.originalResponseBody }}</pre>
            </div>
          </div>

          <div v-else class="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <!-- 转换后请求 -->
            <div>
              <h3 class="text-sm font-medium mb-2">请求头</h3>
              <pre class="bg-muted p-3 rounded-md text-xs overflow-auto max-h-40">{{ parsedDetail?.convertedRequestHeaders }}</pre>
              <h3 class="text-sm font-medium mt-4 mb-2">请求体</h3>
              <pre class="bg-muted p-3 rounded-md text-xs overflow-auto max-h-60">{{ parsedDetail?.convertedRequestBody }}</pre>
            </div>
            <!-- 转换后响应 -->
            <div>
              <h3 class="text-sm font-medium mb-2">响应头</h3>
              <pre class="bg-muted p-3 rounded-md text-xs overflow-auto max-h-40">{{ parsedDetail?.convertedResponseHeaders }}</pre>
              <h3 class="text-sm font-medium mt-4 mb-2">响应体</h3>
              <pre class="bg-muted p-3 rounded-md text-xs overflow-auto max-h-60">{{ parsedDetail?.convertedResponseBody }}</pre>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>
