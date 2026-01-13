<script setup lang="ts">
import { ref, onMounted } from 'vue';
import { api } from '@/api/client';
import { formatDate } from '@/lib/utils';
import { Plus, Copy, Trash2, Check, Key } from 'lucide-vue-next';

const loading = ref(true);
const apiKeys = ref<any[]>([]);
const configs = ref<any[]>([]);
const error = ref<string | null>(null);
const showCreateDialog = ref(false);
const copiedId = ref<number | null>(null);

const newApiKey = ref({
  name: '',
  configId: null as number | null,
});

onMounted(async () => {
  await Promise.all([loadApiKeys(), loadConfigs()]);
});

async function loadApiKeys() {
  loading.value = true;
  try {
    apiKeys.value = await api.get('/admin/api-keys');
  } catch (e) {
    error.value = e instanceof Error ? e.message : '加载失败';
  } finally {
    loading.value = false;
  }
}

async function loadConfigs() {
  try {
    configs.value = await api.get('/admin/configs');
  } catch (e) {
    console.error('Failed to load configs:', e);
  }
}

async function createApiKey() {
  try {
    await api.post('/admin/api-keys', newApiKey.value);
    showCreateDialog.value = false;
    newApiKey.value = { name: '', configId: null };
    await loadApiKeys();
  } catch (e) {
    error.value = e instanceof Error ? e.message : '创建失败';
  }
}

async function deleteApiKey(id: number) {
  if (!confirm('确定要删除这个 API Key 吗？')) return;
  try {
    await api.delete(`/admin/api-keys/${id}`);
    await loadApiKeys();
  } catch (e) {
    error.value = e instanceof Error ? e.message : '删除失败';
  }
}

async function toggleEnabled(apiKey: any) {
  try {
    await api.put(`/admin/api-keys/${apiKey.id}`, {
      ...apiKey,
      isEnabled: !apiKey.isEnabled,
    });
    await loadApiKeys();
  } catch (e) {
    error.value = e instanceof Error ? e.message : '更新失败';
  }
}

function copyKey(key: string, id: number) {
  navigator.clipboard.writeText(key);
  copiedId.value = id;
  setTimeout(() => {
    copiedId.value = null;
  }, 2000);
}

function maskKey(key: string) {
  if (key.length <= 8) return key;
  return key.slice(0, 7) + '...' + key.slice(-4);
}
</script>

<template>
  <div>
    <div class="flex items-center justify-between mb-6">
      <h1 class="text-2xl font-bold">API Key 管理</h1>
      <button
        class="flex items-center gap-2 px-4 py-2 bg-primary text-primary-foreground rounded-md font-medium hover:bg-primary/90 transition-colors"
        @click="showCreateDialog = true"
      >
        <Plus class="h-4 w-4" />
        新建 API Key
      </button>
    </div>

    <div v-if="loading" class="flex items-center justify-center py-12">
      <div class="animate-spin rounded-full h-8 w-8 border-b-2 border-primary"></div>
    </div>

    <div v-else-if="error" class="bg-destructive/10 text-destructive p-4 rounded-lg mb-4">
      {{ error }}
    </div>

    <div v-else class="bg-card rounded-lg border overflow-hidden">
      <table class="w-full">
        <thead>
          <tr class="border-b bg-muted/50">
            <th class="text-left p-3 text-sm font-medium text-muted-foreground">名称</th>
            <th class="text-left p-3 text-sm font-medium text-muted-foreground">Key</th>
            <th class="text-left p-3 text-sm font-medium text-muted-foreground">绑定配置</th>
            <th class="text-left p-3 text-sm font-medium text-muted-foreground">状态</th>
            <th class="text-left p-3 text-sm font-medium text-muted-foreground">创建时间</th>
            <th class="text-right p-3 text-sm font-medium text-muted-foreground">操作</th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="apiKey in apiKeys"
            :key="apiKey.id"
            class="border-b last:border-0 hover:bg-muted/50"
          >
            <td class="p-3">
              <div class="flex items-center gap-2">
                <Key class="h-4 w-4 text-muted-foreground" />
                <span class="font-medium">{{ apiKey.name || '未命名' }}</span>
              </div>
            </td>
            <td class="p-3">
              <div class="flex items-center gap-2">
                <code class="text-sm bg-muted px-2 py-0.5 rounded font-mono">
                  {{ maskKey(apiKey.key) }}
                </code>
                <button
                  class="p-1 hover:bg-muted rounded transition-colors"
                  @click="copyKey(apiKey.key, apiKey.id)"
                >
                  <Check v-if="copiedId === apiKey.id" class="h-4 w-4 text-green-500" />
                  <Copy v-else class="h-4 w-4 text-muted-foreground" />
                </button>
              </div>
            </td>
            <td class="p-3 text-sm">
              {{ apiKey.configName || '未绑定' }}
            </td>
            <td class="p-3">
              <button
                :class="[
                  'px-2 py-0.5 rounded text-xs font-medium transition-colors',
                  apiKey.isEnabled
                    ? 'bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-200 hover:bg-green-200 dark:hover:bg-green-800'
                    : 'bg-red-100 text-red-800 dark:bg-red-900 dark:text-red-200 hover:bg-red-200 dark:hover:bg-red-800',
                ]"
                @click="toggleEnabled(apiKey)"
              >
                {{ apiKey.isEnabled ? '启用' : '禁用' }}
              </button>
            </td>
            <td class="p-3 text-sm text-muted-foreground">
              {{ formatDate(apiKey.createdAt) }}
            </td>
            <td class="p-3 text-right">
              <button
                class="p-2 hover:bg-destructive/10 text-destructive rounded-md transition-colors"
                @click="deleteApiKey(apiKey.id)"
              >
                <Trash2 class="h-4 w-4" />
              </button>
            </td>
          </tr>
          <tr v-if="apiKeys.length === 0">
            <td colspan="6" class="p-8 text-center text-muted-foreground">
              暂无 API Key，点击上方按钮创建
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <!-- Create dialog -->
    <div
      v-if="showCreateDialog"
      class="fixed inset-0 z-50 flex items-center justify-center bg-black/50"
      @click.self="showCreateDialog = false"
    >
      <div class="bg-card rounded-lg border shadow-lg w-full max-w-md p-6">
        <h2 class="text-lg font-semibold mb-4">新建 API Key</h2>
        <form @submit.prevent="createApiKey">
          <div class="space-y-4">
            <div>
              <label class="block text-sm font-medium mb-1">名称（可选）</label>
              <input
                v-model="newApiKey.name"
                type="text"
                class="w-full px-3 py-2 border rounded-md bg-background"
                placeholder="例如：Cursor IDE"
              />
            </div>
            <div>
              <label class="block text-sm font-medium mb-1">绑定配置</label>
              <select
                v-model="newApiKey.configId"
                class="w-full px-3 py-2 border rounded-md bg-background"
              >
                <option :value="null">不绑定</option>
                <option v-for="config in configs" :key="config.id" :value="config.id">
                  {{ config.name }}
                </option>
              </select>
              <p class="text-xs text-muted-foreground mt-1">
                绑定配置后，使用此 Key 的请求将按配置的协议进行转换
              </p>
            </div>
          </div>
          <div class="flex justify-end gap-2 mt-6">
            <button
              type="button"
              class="px-4 py-2 border rounded-md hover:bg-muted transition-colors"
              @click="showCreateDialog = false"
            >
              取消
            </button>
            <button
              type="submit"
              class="px-4 py-2 bg-primary text-primary-foreground rounded-md hover:bg-primary/90 transition-colors"
            >
              创建
            </button>
          </div>
        </form>
      </div>
    </div>
  </div>
</template>
