<script setup lang="ts">
import { ref, onMounted } from 'vue';
import { api } from '@/api/client';
import { Plus, Trash2, Globe, Lock, ChevronDown, ChevronRight, X, Edit2 } from 'lucide-vue-next';

const loading = ref(true);
const channels = ref<any[]>([]);
const error = ref<string | null>(null);
const showCreateDialog = ref(false);
const showEditDialog = ref(false);
const expandedChannels = ref<Set<number>>(new Set());
const editingChannel = ref<any>(null);

// 添加/编辑模型对话框
const showModelDialog = ref(false);
const modelChannelId = ref<number | null>(null);
const editingModelId = ref<number | null>(null);
const modelForm = ref({
  modelName: '',
  inputPrice: 0,
  outputPrice: 0,
  cacheReadPrice: 0,
  cacheWritePrice: 0,
});

const newChannel = ref({
  name: '',
  inputProtocol: 'openai',
  outputProtocol: 'openai',
  apiBase: '',
  apiKey: '',
});

const protocols = [
  { value: 'openai', label: 'OpenAI Chat Completions' },
  { value: 'openai-responses', label: 'OpenAI Responses' },
  { value: 'anthropic', label: 'Anthropic' },
  { value: 'gemini', label: 'Gemini' },
];

onMounted(async () => {
  await loadChannels();
});

async function loadChannels() {
  loading.value = true;
  try {
    channels.value = await api.get('/admin/channels');
  } catch (e) {
    error.value = e instanceof Error ? e.message : '加载失败';
  } finally {
    loading.value = false;
  }
}

async function createChannel() {
  try {
    await api.post('/admin/channels', newChannel.value);
    showCreateDialog.value = false;
    newChannel.value = { name: '', inputProtocol: 'openai', outputProtocol: 'openai', apiBase: '', apiKey: '' };
    await loadChannels();
  } catch (e) {
    error.value = e instanceof Error ? e.message : '创建失败';
  }
}

function openEditDialog(channel: any) {
  editingChannel.value = { ...channel };
  showEditDialog.value = true;
}

async function saveChannel() {
  if (!editingChannel.value) return;
  try {
    await api.put(`/admin/channels/${editingChannel.value.id}`, editingChannel.value);
    showEditDialog.value = false;
    await loadChannels();
  } catch (e) {
    error.value = e instanceof Error ? e.message : '保存失败';
  }
}

async function togglePublic(channel: any) {
  const action = channel.isPublic ? '设为私有' : '公开给其他用户';
  if (!confirm(`确定要${action}吗？公开后其他用户可以使用此渠道，但无法查看你的 API Key。`)) return;
  try {
    await api.put(`/admin/channels/${channel.id}`, {
      ...channel,
      isPublic: !channel.isPublic,
    });
    await loadChannels();
  } catch (e) {
    error.value = e instanceof Error ? e.message : '更新失败';
  }
}

async function deleteChannel(id: number) {
  if (!confirm('确定要删除这个渠道吗？')) return;
  try {
    await api.delete(`/admin/channels/${id}`);
    await loadChannels();
  } catch (e) {
    error.value = e instanceof Error ? e.message : '删除失败';
  }
}

function openAddModelDialog(channelId: number) {
  modelChannelId.value = channelId;
  editingModelId.value = null;
  modelForm.value = {
    modelName: '',
    inputPrice: 0,
    outputPrice: 0,
    cacheReadPrice: 0,
    cacheWritePrice: 0,
  };
  showModelDialog.value = true;
}

function openEditModelDialog(channelId: number, model: any) {
  modelChannelId.value = channelId;
  editingModelId.value = model.id;
  modelForm.value = {
    modelName: model.modelName,
    inputPrice: model.inputPrice || 0,
    outputPrice: model.outputPrice || 0,
    cacheReadPrice: model.cacheReadPrice || 0,
    cacheWritePrice: model.cacheWritePrice || 0,
  };
  showModelDialog.value = true;
}

async function saveModel() {
  if (!modelChannelId.value) return;

  try {
    if (editingModelId.value) {
      // 编辑模式
      await api.put(`/admin/channels/${modelChannelId.value}/models/${editingModelId.value}`, modelForm.value);
    } else {
      // 添加模式
      await api.post(`/admin/channels/${modelChannelId.value}/models`, modelForm.value);
    }
    showModelDialog.value = false;
    await loadChannels();
  } catch (e) {
    error.value = e instanceof Error ? e.message : '保存失败';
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
      <h1 class="text-2xl font-bold">渠道管理</h1>
      <button
        class="flex items-center gap-2 px-4 py-2 bg-primary text-primary-foreground rounded-md font-medium hover:bg-primary/90 transition-colors"
        @click="showCreateDialog = true"
      >
        <Plus class="h-4 w-4" />
        新建渠道
      </button>
    </div>

    <div v-if="loading" class="flex items-center justify-center py-12">
      <div class="animate-spin rounded-full h-8 w-8 border-b-2 border-primary"></div>
    </div>

    <div v-else-if="error" class="bg-destructive/10 text-destructive p-4 rounded-lg mb-4">
      {{ error }}
      <button class="ml-2 underline" @click="error = null">关闭</button>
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
                      'inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs font-medium',
                      channel.isPublic
                        ? 'bg-blue-100 text-blue-800 dark:bg-blue-900 dark:text-blue-200'
                        : 'bg-gray-100 text-gray-800 dark:bg-gray-800 dark:text-gray-200',
                    ]"
                  >
                    <Globe v-if="channel.isPublic" class="h-3 w-3" />
                    <Lock v-else class="h-3 w-3" />
                    {{ channel.isPublic ? '公共' : '私有' }}
                  </span>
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
                  <span>{{ channel.models?.length || 0 }} 个模型</span>
                  <span v-if="!channel.isOwner" class="text-xs text-muted-foreground italic">
                    (来自其他用户)
                  </span>
                </div>
              </div>
            </div>
            <div v-if="channel.isOwner" class="flex items-center gap-2">
              <button
                :class="[
                  'px-2 py-1 text-xs rounded-md transition-colors',
                  channel.isPublic
                    ? 'bg-blue-100 text-blue-800 hover:bg-blue-200 dark:bg-blue-900 dark:text-blue-200 dark:hover:bg-blue-800'
                    : 'bg-gray-100 text-gray-800 hover:bg-gray-200 dark:bg-gray-800 dark:text-gray-200 dark:hover:bg-gray-700',
                ]"
                @click="togglePublic(channel)"
              >
                {{ channel.isPublic ? '设为私有' : '公开' }}
              </button>
              <button
                class="p-2 hover:bg-muted rounded-md transition-colors"
                title="编辑"
                @click="openEditDialog(channel)"
              >
                <Edit2 class="h-4 w-4" />
              </button>
              <button
                class="p-2 hover:bg-destructive/10 text-destructive rounded-md transition-colors"
                title="删除"
                @click="deleteChannel(channel.id)"
              >
                <Trash2 class="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>

        <!-- Models -->
        <div v-if="expandedChannels.has(channel.id)" class="border-t p-4 bg-muted/30">
          <div class="flex items-center justify-between mb-3">
            <span class="text-sm font-medium">模型列表</span>
            <button
              v-if="channel.isOwner"
              class="text-sm text-primary hover:underline"
              @click="openAddModelDialog(channel.id)"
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
                <span class="font-mono font-medium">{{ model.modelName }}</span>
                <span class="text-muted-foreground ml-2">
                  输入: ${{ model.inputPrice }}/M | 输出: ${{ model.outputPrice }}/M
                </span>
                <span v-if="model.cacheReadPrice || model.cacheWritePrice" class="text-muted-foreground ml-2">
                  | 缓存读: ${{ model.cacheReadPrice }}/M | 缓存写: ${{ model.cacheWritePrice }}/M
                </span>
              </div>
              <div v-if="channel.isOwner" class="flex items-center gap-1">
                <button
                  class="p-1 hover:bg-muted rounded transition-colors"
                  title="编辑"
                  @click="openEditModelDialog(channel.id, model)"
                >
                  <Edit2 class="h-3 w-3" />
                </button>
                <button
                  class="p-1 hover:bg-destructive/10 text-destructive rounded transition-colors"
                  title="删除"
                  @click="deleteModel(channel.id, model.id)"
                >
                  <Trash2 class="h-3 w-3" />
                </button>
              </div>
            </div>
            <div v-if="!channel.models?.length" class="text-sm text-muted-foreground text-center py-4">
              暂无模型
            </div>
          </div>
        </div>
      </div>

      <div v-if="channels.length === 0" class="text-center py-12 text-muted-foreground">
        暂无渠道，点击上方按钮创建
      </div>
    </div>

    <!-- Create Channel dialog -->
    <div
      v-if="showCreateDialog"
      class="fixed inset-0 z-50 flex items-center justify-center bg-black/50"
      @click.self="showCreateDialog = false"
    >
      <div class="bg-card rounded-lg border shadow-lg w-full max-w-md p-6">
        <h2 class="text-lg font-semibold mb-4">新建渠道</h2>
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

    <!-- Add/Edit Model dialog -->
    <div
      v-if="showModelDialog"
      class="fixed inset-0 z-50 flex items-center justify-center bg-black/50"
      @click.self="showModelDialog = false"
    >
      <div class="bg-card rounded-lg border shadow-lg w-full max-w-md p-6">
        <div class="flex items-center justify-between mb-4">
          <h2 class="text-lg font-semibold">{{ editingModelId ? '编辑模型' : '添加模型' }}</h2>
          <button class="p-1 hover:bg-muted rounded" @click="showModelDialog = false">
            <X class="h-5 w-5" />
          </button>
        </div>
        <form @submit.prevent="saveModel">
          <div class="space-y-4">
            <div>
              <label class="block text-sm font-medium mb-1">模型名称 *</label>
              <input
                v-model="modelForm.modelName"
                type="text"
                class="w-full px-3 py-2 border rounded-md bg-background"
                placeholder="gpt-4o"
                required
              />
              <p class="text-xs text-muted-foreground mt-1">上游 API 的实际模型名称</p>
            </div>
            <div class="grid grid-cols-2 gap-4">
              <div>
                <label class="block text-sm font-medium mb-1">输入价格 ($/M tokens)</label>
                <input
                  v-model.number="modelForm.inputPrice"
                  type="number"
                  step="0.001"
                  class="w-full px-3 py-2 border rounded-md bg-background"
                  placeholder="2.5"
                />
              </div>
              <div>
                <label class="block text-sm font-medium mb-1">输出价格 ($/M tokens)</label>
                <input
                  v-model.number="modelForm.outputPrice"
                  type="number"
                  step="0.001"
                  class="w-full px-3 py-2 border rounded-md bg-background"
                  placeholder="10"
                />
              </div>
            </div>
            <div class="grid grid-cols-2 gap-4">
              <div>
                <label class="block text-sm font-medium mb-1">缓存读取价格 ($/M)</label>
                <input
                  v-model.number="modelForm.cacheReadPrice"
                  type="number"
                  step="0.001"
                  class="w-full px-3 py-2 border rounded-md bg-background"
                  placeholder="0.25"
                />
              </div>
              <div>
                <label class="block text-sm font-medium mb-1">缓存写入价格 ($/M)</label>
                <input
                  v-model.number="modelForm.cacheWritePrice"
                  type="number"
                  step="0.001"
                  class="w-full px-3 py-2 border rounded-md bg-background"
                  placeholder="3.75"
                />
              </div>
            </div>
          </div>
          <div class="flex justify-end gap-2 mt-6">
            <button
              type="button"
              class="px-4 py-2 border rounded-md hover:bg-muted transition-colors"
              @click="showModelDialog = false"
            >
              取消
            </button>
            <button
              type="submit"
              class="px-4 py-2 bg-primary text-primary-foreground rounded-md hover:bg-primary/90 transition-colors"
            >
              {{ editingModelId ? '保存' : '添加' }}
            </button>
          </div>
        </form>
      </div>
    </div>

    <!-- Edit Channel dialog -->
    <div
      v-if="showEditDialog && editingChannel"
      class="fixed inset-0 z-50 flex items-center justify-center bg-black/50"
      @click.self="showEditDialog = false"
    >
      <div class="bg-card rounded-lg border shadow-lg w-full max-w-md p-6">
        <div class="flex items-center justify-between mb-4">
          <h2 class="text-lg font-semibold">编辑渠道</h2>
          <button class="p-1 hover:bg-muted rounded" @click="showEditDialog = false">
            <X class="h-5 w-5" />
          </button>
        </div>
        <form @submit.prevent="saveChannel">
          <div class="space-y-4">
            <div>
              <label class="block text-sm font-medium mb-1">名称</label>
              <input
                v-model="editingChannel.name"
                type="text"
                class="w-full px-3 py-2 border rounded-md bg-background"
                required
              />
            </div>
            <div>
              <label class="block text-sm font-medium mb-1">API Base URL</label>
              <input
                v-model="editingChannel.apiBase"
                type="url"
                class="w-full px-3 py-2 border rounded-md bg-background"
                required
              />
            </div>
            <div>
              <label class="block text-sm font-medium mb-1">API Key</label>
              <input
                v-model="editingChannel.apiKey"
                type="password"
                class="w-full px-3 py-2 border rounded-md bg-background"
                placeholder="留空则不修改"
              />
              <p class="text-xs text-muted-foreground mt-1">留空则保持原有 API Key</p>
            </div>
            <div class="grid grid-cols-2 gap-4">
              <div>
                <label class="block text-sm font-medium mb-1">输入协议</label>
                <select
                  v-model="editingChannel.inputProtocol"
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
                  v-model="editingChannel.outputProtocol"
                  class="w-full px-3 py-2 border rounded-md bg-background"
                >
                  <option v-for="p in protocols" :key="p.value" :value="p.value">
                    {{ p.label }}
                  </option>
                </select>
              </div>
            </div>
            <div class="flex items-center gap-4">
              <label class="flex items-center gap-2">
                <input
                  v-model="editingChannel.isEnabled"
                  type="checkbox"
                  class="rounded"
                />
                <span class="text-sm">启用</span>
              </label>
              <label class="flex items-center gap-2">
                <input
                  v-model="editingChannel.isPublic"
                  type="checkbox"
                  class="rounded"
                />
                <span class="text-sm">公开给其他用户</span>
              </label>
            </div>
          </div>
          <div class="flex justify-end gap-2 mt-6">
            <button
              type="button"
              class="px-4 py-2 border rounded-md hover:bg-muted transition-colors"
              @click="showEditDialog = false"
            >
              取消
            </button>
            <button
              type="submit"
              class="px-4 py-2 bg-primary text-primary-foreground rounded-md hover:bg-primary/90 transition-colors"
            >
              保存
            </button>
          </div>
        </form>
      </div>
    </div>
  </div>
</template>
