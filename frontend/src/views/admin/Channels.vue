<script setup lang="ts">
import { ref, onMounted } from 'vue';
import { api } from '@/api/client';
import { Globe, Plus, Trash2, ChevronDown, ChevronRight } from 'lucide-vue-next';

const loading = ref(true);
const channels = ref<any[]>([]);
const error = ref<string | null>(null);
const showCreateDialog = ref(false);
const expandedChannels = ref<Set<number>>(new Set());

const newChannel = ref({
  name: '',
  inputProtocol: 'openai',
  outputProtocol: 'openai',
  apiBase: '',
  apiKey: '',
  priority: 0,
});

const protocols = [
  { value: 'openai', label: 'OpenAI' },
  { value: 'anthropic', label: 'Anthropic' },
  { value: 'gemini', label: 'Gemini' },
];

onMounted(async () => {
  await loadChannels();
});

async function loadChannels() {
  loading.value = true;
  try {
    channels.value = await api.get('/admin/public-channels');
  } catch (e) {
    error.value = e instanceof Error ? e.message : '加载失败';
  } finally {
    loading.value = false;
  }
}

async function createChannel() {
  try {
    await api.post('/admin/public-channels', newChannel.value);
    showCreateDialog.value = false;
    newChannel.value = { name: '', inputProtocol: 'openai', outputProtocol: 'openai', apiBase: '', apiKey: '', priority: 0 };
    await loadChannels();
  } catch (e) {
    error.value = e instanceof Error ? e.message : '创建失败';
  }
}

async function deleteChannel(id: number) {
  if (!confirm('确定要删除这个公共渠道吗？这将影响所有使用此渠道的用户。')) return;
  try {
    await api.delete(`/admin/channels/${id}`);
    await loadChannels();
  } catch (e) {
    error.value = e instanceof Error ? e.message : '删除失败';
  }
}

async function addModel(channelId: number) {
  const modelName = prompt('请输入模型名称');
  if (!modelName) return;

  const inputPrice = parseFloat(prompt('输入价格 ($/M tokens)', '0') || '0');
  const outputPrice = parseFloat(prompt('输出价格 ($/M tokens)', '0') || '0');

  try {
    await api.post(`/admin/channels/${channelId}/models`, {
      modelName,
      inputPrice,
      outputPrice,
      cacheReadPrice: 0,
      cacheWritePrice: 0,
    });
    await loadChannels();
  } catch (e) {
    error.value = e instanceof Error ? e.message : '添加失败';
  }
}

async function deleteModel(channelId: number, modelId: number) {
  if (!confirm('确定要删除这个模型吗？')) return;
  try {
    await api.delete(`/admin/channels/${channelId}/models/${modelId}`);
    await loadChannels();
  } catch (e) {
    error.value = e instanceof Error ? e.message : '删除失败';
  }
}

function toggleExpand(channelId: number) {
  if (expandedChannels.value.has(channelId)) {
    expandedChannels.value.delete(channelId);
  } else {
    expandedChannels.value.add(channelId);
  }
}
</script>

<template>
  <div>
    <div class="flex items-center justify-between mb-6">
      <div class="flex items-center gap-3">
        <Globe class="h-6 w-6" />
        <h1 class="text-2xl font-bold">公共渠道管理</h1>
      </div>
      <button
        class="flex items-center gap-2 px-4 py-2 bg-primary text-primary-foreground rounded-md font-medium hover:bg-primary/90 transition-colors"
        @click="showCreateDialog = true"
      >
        <Plus class="h-4 w-4" />
        新建公共渠道
      </button>
    </div>

    <p class="text-muted-foreground mb-6">
      公共渠道对所有用户可见，用户可以在自己的配置中使用这些渠道
    </p>

    <div v-if="loading" class="flex items-center justify-center py-12">
      <div class="animate-spin rounded-full h-8 w-8 border-b-2 border-primary"></div>
    </div>

    <div v-else-if="error" class="bg-destructive/10 text-destructive p-4 rounded-lg mb-4">
      {{ error }}
    </div>

    <div v-else class="space-y-4">
      <div
        v-for="channel in channels"
        :key="channel.id"
        class="bg-card rounded-lg border"
      >
        <div class="p-4">
          <div class="flex items-start justify-between">
            <div class="flex items-start gap-3">
              <button
                class="p-1 hover:bg-muted rounded transition-colors mt-0.5"
                @click="toggleExpand(channel.id)"
              >
                <ChevronDown v-if="expandedChannels.has(channel.id)" class="h-4 w-4" />
                <ChevronRight v-else class="h-4 w-4" />
              </button>
              <div>
                <div class="flex items-center gap-2 mb-1">
                  <h3 class="font-semibold">{{ channel.name }}</h3>
                  <span
                    :class="[
                      'px-2 py-0.5 rounded text-xs font-medium',
                      channel.isEnabled
                        ? 'bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-200'
                        : 'bg-red-100 text-red-800 dark:bg-red-900 dark:text-red-200',
                    ]"
                  >
                    {{ channel.isEnabled ? '启用' : '禁用' }}
                  </span>
                </div>
                <div class="text-sm text-muted-foreground">
                  {{ channel.apiBase }}
                </div>
                <div class="flex items-center gap-4 text-sm text-muted-foreground mt-1">
                  <span>{{ channel.inputProtocol }} → {{ channel.outputProtocol }}</span>
                  <span>优先级: {{ channel.priority }}</span>
                  <span>{{ channel.models?.length || 0 }} 个模型</span>
                </div>
              </div>
            </div>
            <button
              class="p-2 hover:bg-destructive/10 text-destructive rounded-md transition-colors"
              @click="deleteChannel(channel.id)"
            >
              <Trash2 class="h-4 w-4" />
            </button>
          </div>
        </div>

        <!-- Models -->
        <div v-if="expandedChannels.has(channel.id)" class="border-t p-4 bg-muted/30">
          <div class="flex items-center justify-between mb-3">
            <span class="text-sm font-medium">模型列表</span>
            <button
              class="text-sm text-primary hover:underline"
              @click="addModel(channel.id)"
            >
              + 添加模型
            </button>
          </div>
          <div class="space-y-2">
            <div
              v-for="model in channel.models"
              :key="model.id"
              class="flex items-center justify-between bg-background rounded px-3 py-2 text-sm"
            >
              <div>
                <span class="font-mono">{{ model.modelName }}</span>
                <span class="text-muted-foreground ml-2">
                  (输入: ${{ model.inputPrice }}/M, 输出: ${{ model.outputPrice }}/M)
                </span>
              </div>
              <button
                class="p-1 hover:bg-destructive/10 text-destructive rounded transition-colors"
                @click="deleteModel(channel.id, model.id)"
              >
                <Trash2 class="h-3 w-3" />
              </button>
            </div>
            <div v-if="!channel.models?.length" class="text-sm text-muted-foreground text-center py-4">
              暂无模型
            </div>
          </div>
        </div>
      </div>

      <div v-if="channels.length === 0" class="text-center py-12 text-muted-foreground">
        暂无公共渠道，点击上方按钮创建
      </div>
    </div>

    <!-- Create dialog -->
    <div
      v-if="showCreateDialog"
      class="fixed inset-0 z-50 flex items-center justify-center bg-black/50"
      @click.self="showCreateDialog = false"
    >
      <div class="bg-card rounded-lg border shadow-lg w-full max-w-md p-6">
        <h2 class="text-lg font-semibold mb-4">新建公共渠道</h2>
        <form @submit.prevent="createChannel">
          <div class="space-y-4">
            <div>
              <label class="block text-sm font-medium mb-1">名称</label>
              <input
                v-model="newChannel.name"
                type="text"
                class="w-full px-3 py-2 border rounded-md bg-background"
                required
              />
            </div>
            <div>
              <label class="block text-sm font-medium mb-1">API Base URL</label>
              <input
                v-model="newChannel.apiBase"
                type="url"
                class="w-full px-3 py-2 border rounded-md bg-background"
                placeholder="https://api.openai.com/v1/chat/completions"
                required
              />
            </div>
            <div>
              <label class="block text-sm font-medium mb-1">API Key</label>
              <input
                v-model="newChannel.apiKey"
                type="password"
                class="w-full px-3 py-2 border rounded-md bg-background"
                required
              />
            </div>
            <div class="grid grid-cols-2 gap-4">
              <div>
                <label class="block text-sm font-medium mb-1">输入协议</label>
                <select
                  v-model="newChannel.inputProtocol"
                  class="w-full px-3 py-2 border rounded-md bg-background"
                >
                  <option v-for="p in protocols" :key="p.value" :value="p.value">
                    {{ p.label }}
                  </option>
                </select>
              </div>
              <div>
                <label class="block text-sm font-medium mb-1">输出协议</label>
                <select
                  v-model="newChannel.outputProtocol"
                  class="w-full px-3 py-2 border rounded-md bg-background"
                >
                  <option v-for="p in protocols" :key="p.value" :value="p.value">
                    {{ p.label }}
                  </option>
                </select>
              </div>
            </div>
            <div>
              <label class="block text-sm font-medium mb-1">优先级</label>
              <input
                v-model.number="newChannel.priority"
                type="number"
                class="w-full px-3 py-2 border rounded-md bg-background"
              />
              <p class="text-xs text-muted-foreground mt-1">数字越小优先级越高</p>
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
