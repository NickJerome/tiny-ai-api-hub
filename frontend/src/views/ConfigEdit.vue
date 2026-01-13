<script setup lang="ts">
import { ref, onMounted } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { api } from '@/api/client';
import { ArrowLeft, Plus, Trash2, Save, X, ChevronsUp, ChevronUp, ChevronDown, ChevronsDown } from 'lucide-vue-next';

const route = useRoute();
const router = useRouter();
const configId = parseInt(route.params.id as string);

const loading = ref(true);
const saving = ref(false);
const error = ref<string | null>(null);

const config = ref<any>(null);
const channels = ref<any[]>([]);

// 添加/编辑模型对话框
const showModelDialog = ref(false);
const editingModel = ref<any>(null);
const modelForm = ref({
  name: '',
  displayName: '',
  inputProtocol: 'openai',
  outputProtocol: 'openai',
  maxTokens: null as number | null,
  reasoningEffort: '',
  reasoningBudget: null as number | null,
  requestProcessors: '',
  responseProcessors: '',
});

// 添加映射对话框
const showMappingDialog = ref(false);
const mappingModelId = ref<number | null>(null);
const mappingForm = ref({
  channelId: null as number | null,
  channelModelId: null as number | null,
  priority: 0,
});

const protocols = [
  { value: 'openai', label: 'OpenAI' },
  { value: 'anthropic', label: 'Anthropic' },
  { value: 'gemini', label: 'Gemini' },
  { value: 'openai-responses', label: 'OpenAI Responses' },
];

const reasoningEfforts = [
  { value: '', label: '不设置' },
  { value: 'low', label: 'Low' },
  { value: 'medium', label: 'Medium' },
  { value: 'high', label: 'High' },
];

onMounted(async () => {
  await Promise.all([loadConfig(), loadChannels()]);
});

async function loadConfig() {
  loading.value = true;
  try {
    config.value = await api.get(`/admin/configs/${configId}`);
  } catch (e) {
    error.value = e instanceof Error ? e.message : '加载失败';
  } finally {
    loading.value = false;
  }
}

async function loadChannels() {
  try {
    channels.value = await api.get('/admin/channels');
  } catch (e) {
    console.error('Failed to load channels:', e);
  }
}

async function saveConfig() {
  saving.value = true;
  try {
    await api.put(`/admin/configs/${configId}`, {
      name: config.value.name,
      description: config.value.description,
      isPublic: config.value.isPublic,
      requestProcessors: config.value.requestProcessors,
      responseProcessors: config.value.responseProcessors,
    });
    error.value = null;
  } catch (e) {
    error.value = e instanceof Error ? e.message : '保存失败';
  } finally {
    saving.value = false;
  }
}

// 打开添加模型对话框
function openAddModelDialog() {
  editingModel.value = null;
  modelForm.value = {
    name: '',
    displayName: '',
    inputProtocol: 'openai',
    outputProtocol: 'openai',
    maxTokens: null,
    reasoningEffort: '',
    reasoningBudget: null,
    requestProcessors: '',
    responseProcessors: '',
  };
  showModelDialog.value = true;
}

// 打开编辑模型对话框
function openEditModelDialog(model: any) {
  editingModel.value = model;
  // 将数组转为 JSON 字符串显示
  const reqProc = Array.isArray(model.requestProcessors) 
    ? JSON.stringify(model.requestProcessors) 
    : (model.requestProcessors || '');
  const resProc = Array.isArray(model.responseProcessors) 
    ? JSON.stringify(model.responseProcessors) 
    : (model.responseProcessors || '');
  
  modelForm.value = {
    name: model.name,
    displayName: model.displayName || '',
    inputProtocol: model.inputProtocol || 'openai',
    outputProtocol: model.outputProtocol || 'openai',
    maxTokens: model.maxTokens || null,
    reasoningEffort: model.reasoningEffort || '',
    reasoningBudget: model.reasoningBudget || null,
    requestProcessors: reqProc,
    responseProcessors: resProc,
  };
  showModelDialog.value = true;
}

// 解析 processor 字符串为数组
function parseProcessors(str: string): string[] | null {
  if (!str || str.trim() === '') return null;
  try {
    const parsed = JSON.parse(str);
    return Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

// 保存模型
async function saveModel() {
  try {
    const payload = {
      name: modelForm.value.name,
      displayName: modelForm.value.displayName,
      inputProtocol: modelForm.value.inputProtocol,
      outputProtocol: modelForm.value.outputProtocol,
      maxTokens: modelForm.value.maxTokens,
      reasoningEffort: modelForm.value.reasoningEffort,
      reasoningBudget: modelForm.value.reasoningBudget,
      requestProcessors: parseProcessors(modelForm.value.requestProcessors),
      responseProcessors: parseProcessors(modelForm.value.responseProcessors),
    };

    if (editingModel.value) {
      // 更新
      const updated = await api.put<Record<string, unknown>>(`/admin/configs/${configId}/models/${editingModel.value.id}`, payload);
      const idx = config.value.models.findIndex((m: any) => m.id === editingModel.value.id);
      if (idx !== -1) {
        Object.assign(config.value.models[idx], updated);
      }
    } else {
      // 新建
      const model = await api.post<Record<string, unknown>>(`/admin/configs/${configId}/models`, payload);
      config.value.models.push({ ...model, mappings: [] });
    }
    showModelDialog.value = false;
  } catch (e) {
    error.value = e instanceof Error ? e.message : '保存失败';
  }
}

async function deleteModel(modelId: number) {
  if (!confirm('确定要删除这个模型吗？')) return;

  try {
    await api.delete(`/admin/configs/${configId}/models/${modelId}`);
    config.value.models = config.value.models.filter((m: any) => m.id !== modelId);
  } catch (e) {
    error.value = e instanceof Error ? e.message : '删除失败';
  }
}

// 打开添加映射对话框
function openAddMappingDialog(modelId: number) {
  mappingModelId.value = modelId;
  mappingForm.value = {
    channelId: null,
    channelModelId: null,
    priority: 0,
  };
  showMappingDialog.value = true;
}

// 获取选中渠道的模型列表
function getSelectedChannelModels() {
  if (!mappingForm.value.channelId) return [];
  const channel = channels.value.find(c => c.id === mappingForm.value.channelId);
  return channel?.models || [];
}

// 保存映射
async function saveMapping() {
  if (!mappingModelId.value || !mappingForm.value.channelModelId) return;

  try {
    const mapping = await api.post<Record<string, unknown>>(`/admin/configs/${configId}/models/${mappingModelId.value}/mappings`, {
      channelModelId: mappingForm.value.channelModelId,
      priority: mappingForm.value.priority,
    });
    
    const model = config.value.models.find((m: any) => m.id === mappingModelId.value);
    if (model) {
      // 获取渠道和模型名称
      const channel = channels.value.find(c => c.id === mappingForm.value.channelId);
      const channelModel = channel?.models?.find((m: any) => m.id === mappingForm.value.channelModelId);
      model.mappings.push({
        id: mapping.id,
        channelModelId: mapping.channelModelId,
        priority: mapping.priority,
        channelName: channel?.name,
        modelName: channelModel?.modelName,
      });
    }
    showMappingDialog.value = false;
  } catch (e) {
    error.value = e instanceof Error ? e.message : '添加失败';
  }
}

async function deleteMapping(mappingId: number, modelId: number) {
  try {
    await api.delete(`/admin/mappings/${mappingId}`);
    const model = config.value.models.find((m: any) => m.id === modelId);
    if (model) {
      model.mappings = model.mappings.filter((m: any) => m.id !== mappingId);
    }
  } catch (e) {
    error.value = e instanceof Error ? e.message : '删除失败';
  }
}

// 移动映射优先级
async function moveMapping(modelId: number, mappingId: number, direction: 'top' | 'up' | 'down' | 'bottom') {
  const model = config.value.models.find((m: any) => m.id === modelId);
  if (!model) return;

  const mappings = model.mappings;
  const idx = mappings.findIndex((m: any) => m.id === mappingId);
  if (idx === -1) return;

  let newIdx = idx;
  switch (direction) {
    case 'top':
      newIdx = 0;
      break;
    case 'up':
      newIdx = Math.max(0, idx - 1);
      break;
    case 'down':
      newIdx = Math.min(mappings.length - 1, idx + 1);
      break;
    case 'bottom':
      newIdx = mappings.length - 1;
      break;
  }

  if (newIdx === idx) return;

  // 移动元素
  const [item] = mappings.splice(idx, 1);
  mappings.splice(newIdx, 0, item);

  // 重新计算优先级
  const updates = mappings.map((m: any, i: number) => ({
    id: m.id,
    priority: i,
  }));

  // 更新本地状态
  mappings.forEach((m: any, i: number) => {
    m.priority = i;
  });

  // 保存到后端
  try {
    await api.put('/admin/mappings/batch-priority', { mappings: updates });
  } catch (e) {
    error.value = e instanceof Error ? e.message : '更新优先级失败';
    // 重新加载以恢复状态
    await loadConfig();
  }
}

function goBack() {
  router.push('/configs');
}
</script>

<template>
  <div>
    <div class="flex items-center gap-4 mb-6">
      <button
        class="p-2 hover:bg-muted rounded-md transition-colors"
        @click="goBack"
      >
        <ArrowLeft class="h-5 w-5" />
      </button>
      <h1 class="text-2xl font-bold">编辑配置</h1>
    </div>

    <div v-if="loading" class="flex items-center justify-center py-12">
      <div class="animate-spin rounded-full h-8 w-8 border-b-2 border-primary"></div>
    </div>

    <div v-else-if="error" class="bg-destructive/10 text-destructive p-4 rounded-lg mb-4">
      {{ error }}
      <button class="ml-2 underline" @click="error = null">关闭</button>
    </div>

    <div v-if="config" class="space-y-6">
      <!-- Basic info -->
      <div class="bg-card rounded-lg border p-6">
        <h2 class="font-semibold mb-4">基本信息</h2>
        <div class="grid gap-4">
          <div>
            <label class="block text-sm font-medium mb-1">名称</label>
            <input
              v-model="config.name"
              type="text"
              class="w-full px-3 py-2 border rounded-md bg-background"
            />
          </div>
          <div>
            <label class="block text-sm font-medium mb-1">描述</label>
            <textarea
              v-model="config.description"
              class="w-full px-3 py-2 border rounded-md bg-background"
              rows="2"
            />
          </div>
          <div class="flex items-center gap-2">
            <input
              id="isPublic"
              v-model="config.isPublic"
              type="checkbox"
              class="rounded"
            />
            <label for="isPublic" class="text-sm">公开到配置广场</label>
          </div>
          <div class="flex justify-end">
            <button
              class="flex items-center gap-2 px-4 py-2 bg-primary text-primary-foreground rounded-md hover:bg-primary/90 transition-colors disabled:opacity-50"
              :disabled="saving"
              @click="saveConfig"
            >
              <Save class="h-4 w-4" />
              {{ saving ? '保存中...' : '保存' }}
            </button>
          </div>
        </div>
      </div>

      <!-- Global Processors -->
      <div class="bg-card rounded-lg border p-6">
        <h2 class="font-semibold mb-4">全局处理器</h2>
        <div class="grid gap-4">
          <div>
            <label class="block text-sm font-medium mb-1">请求处理器 (JSON 数组)</label>
            <input
              v-model="config.requestProcessors"
              type="text"
              placeholder='["thinkingTags"]'
              class="w-full px-3 py-2 border rounded-md bg-background font-mono text-sm"
            />
          </div>
          <div>
            <label class="block text-sm font-medium mb-1">响应处理器 (JSON 数组)</label>
            <input
              v-model="config.responseProcessors"
              type="text"
              placeholder='["thinkingTags"]'
              class="w-full px-3 py-2 border rounded-md bg-background font-mono text-sm"
            />
          </div>
        </div>
      </div>

      <!-- Models -->
      <div class="bg-card rounded-lg border p-6">
        <div class="flex items-center justify-between mb-4">
          <h2 class="font-semibold">虚拟模型</h2>
          <button
            class="flex items-center gap-2 px-3 py-1.5 text-sm bg-primary text-primary-foreground rounded-md hover:bg-primary/90 transition-colors"
            @click="openAddModelDialog"
          >
            <Plus class="h-4 w-4" />
            添加模型
          </button>
        </div>

        <div class="space-y-4">
          <div
            v-for="model in config.models"
            :key="model.id"
            class="border rounded-lg p-4"
          >
            <div class="flex items-start justify-between mb-3">
              <div class="flex-1">
                <div class="flex items-center gap-2 mb-1">
                  <span class="font-medium">{{ model.name }}</span>
                  <span v-if="model.displayName && model.displayName !== model.name" class="text-sm text-muted-foreground">
                    ({{ model.displayName }})
                  </span>
                </div>
                <div class="flex items-center gap-3 text-sm text-muted-foreground">
                  <span>{{ model.inputProtocol }} → {{ model.outputProtocol }}</span>
                  <span v-if="model.maxTokens">max: {{ model.maxTokens }}</span>
                  <span v-if="model.reasoningEffort">reasoning: {{ model.reasoningEffort }}</span>
                </div>
              </div>
              <div class="flex items-center gap-1">
                <button
                  class="p-1.5 hover:bg-muted rounded-md transition-colors"
                  title="编辑"
                  @click="openEditModelDialog(model)"
                >
                  <svg class="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
                  </svg>
                </button>
                <button
                  class="p-1.5 hover:bg-destructive/10 text-destructive rounded-md transition-colors"
                  title="删除"
                  @click="deleteModel(model.id)"
                >
                  <Trash2 class="h-4 w-4" />
                </button>
              </div>
            </div>

            <!-- Mappings -->
            <div class="mt-3 pt-3 border-t">
              <div class="text-xs text-muted-foreground mb-2">渠道映射（按优先级排序，越靠前优先级越高）</div>
              <div class="space-y-2">
                <div
                  v-for="(mapping, mappingIdx) in model.mappings"
                  :key="mapping.id"
                  class="flex items-center justify-between bg-muted/50 rounded px-3 py-2 text-sm"
                >
                  <div class="flex items-center gap-2">
                    <span class="text-muted-foreground w-6 text-center">{{ mappingIdx + 1 }}</span>
                    <span>
                      {{ mapping.channelName }} / {{ mapping.modelName }}
                    </span>
                  </div>
                  <div class="flex items-center gap-1">
                    <!-- 移动按钮 -->
                    <button
                      class="p-1 hover:bg-muted rounded transition-colors disabled:opacity-30"
                      title="移到顶部"
                      :disabled="mappingIdx === 0"
                      @click="moveMapping(model.id, mapping.id, 'top')"
                    >
                      <ChevronsUp class="h-3.5 w-3.5" />
                    </button>
                    <button
                      class="p-1 hover:bg-muted rounded transition-colors disabled:opacity-30"
                      title="上移"
                      :disabled="mappingIdx === 0"
                      @click="moveMapping(model.id, mapping.id, 'up')"
                    >
                      <ChevronUp class="h-3.5 w-3.5" />
                    </button>
                    <button
                      class="p-1 hover:bg-muted rounded transition-colors disabled:opacity-30"
                      title="下移"
                      :disabled="mappingIdx === model.mappings.length - 1"
                      @click="moveMapping(model.id, mapping.id, 'down')"
                    >
                      <ChevronDown class="h-3.5 w-3.5" />
                    </button>
                    <button
                      class="p-1 hover:bg-muted rounded transition-colors disabled:opacity-30"
                      title="移到底部"
                      :disabled="mappingIdx === model.mappings.length - 1"
                      @click="moveMapping(model.id, mapping.id, 'bottom')"
                    >
                      <ChevronsDown class="h-3.5 w-3.5" />
                    </button>
                    <div class="w-px h-4 bg-border mx-1"></div>
                    <!-- 删除按钮 -->
                    <button
                      class="p-1 hover:bg-destructive/10 text-destructive rounded transition-colors"
                      title="删除"
                      @click="deleteMapping(mapping.id, model.id)"
                    >
                      <Trash2 class="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
                <button
                  class="text-sm text-primary hover:underline"
                  @click="openAddMappingDialog(model.id)"
                >
                  + 添加渠道映射
                </button>
              </div>
            </div>
          </div>

          <div v-if="config.models.length === 0" class="text-center py-8 text-muted-foreground">
            暂无模型，点击上方按钮添加
          </div>
        </div>
      </div>
    </div>

    <!-- 添加/编辑模型对话框 -->
    <div
      v-if="showModelDialog"
      class="fixed inset-0 z-50 flex items-center justify-center bg-black/50"
      @click.self="showModelDialog = false"
    >
      <div class="bg-card rounded-lg border shadow-lg w-full max-w-lg p-6">
        <div class="flex items-center justify-between mb-4">
          <h2 class="text-lg font-semibold">{{ editingModel ? '编辑模型' : '添加模型' }}</h2>
          <button class="p-1 hover:bg-muted rounded" @click="showModelDialog = false">
            <X class="h-5 w-5" />
          </button>
        </div>
        <form @submit.prevent="saveModel">
          <div class="space-y-4">
            <div class="grid grid-cols-2 gap-4">
              <div>
                <label class="block text-sm font-medium mb-1">模型名称 *</label>
                <input
                  v-model="modelForm.name"
                  type="text"
                  class="w-full px-3 py-2 border rounded-md bg-background"
                  placeholder="gpt-4o"
                  required
                />
                <p class="text-xs text-muted-foreground mt-1">用户请求时使用的名称</p>
              </div>
              <div>
                <label class="block text-sm font-medium mb-1">显示名称</label>
                <input
                  v-model="modelForm.displayName"
                  type="text"
                  class="w-full px-3 py-2 border rounded-md bg-background"
                  placeholder="GPT-4o"
                />
              </div>
            </div>
            <div class="grid grid-cols-2 gap-4">
              <div>
                <label class="block text-sm font-medium mb-1">输入协议</label>
                <select
                  v-model="modelForm.inputProtocol"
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
                  v-model="modelForm.outputProtocol"
                  class="w-full px-3 py-2 border rounded-md bg-background"
                >
                  <option v-for="p in protocols" :key="p.value" :value="p.value">
                    {{ p.label }}
                  </option>
                </select>
              </div>
            </div>
            <div class="grid grid-cols-3 gap-4">
              <div>
                <label class="block text-sm font-medium mb-1">Max Tokens</label>
                <input
                  v-model.number="modelForm.maxTokens"
                  type="number"
                  class="w-full px-3 py-2 border rounded-md bg-background"
                  placeholder="4096"
                />
              </div>
              <div>
                <label class="block text-sm font-medium mb-1">Reasoning Effort</label>
                <select
                  v-model="modelForm.reasoningEffort"
                  class="w-full px-3 py-2 border rounded-md bg-background"
                >
                  <option v-for="r in reasoningEfforts" :key="r.value" :value="r.value">
                    {{ r.label }}
                  </option>
                </select>
              </div>
              <div>
                <label class="block text-sm font-medium mb-1">Reasoning Budget</label>
                <input
                  v-model.number="modelForm.reasoningBudget"
                  type="number"
                  class="w-full px-3 py-2 border rounded-md bg-background"
                  placeholder="10000"
                />
              </div>
            </div>
            <div>
              <label class="block text-sm font-medium mb-1">请求处理器 (JSON 数组)</label>
              <input
                v-model="modelForm.requestProcessors"
                type="text"
                placeholder='["thinkingTags"]'
                class="w-full px-3 py-2 border rounded-md bg-background font-mono text-sm"
              />
            </div>
            <div>
              <label class="block text-sm font-medium mb-1">响应处理器 (JSON 数组)</label>
              <input
                v-model="modelForm.responseProcessors"
                type="text"
                placeholder='["thinkingTags"]'
                class="w-full px-3 py-2 border rounded-md bg-background font-mono text-sm"
              />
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
              {{ editingModel ? '保存' : '添加' }}
            </button>
          </div>
        </form>
      </div>
    </div>

    <!-- 添加映射对话框 -->
    <div
      v-if="showMappingDialog"
      class="fixed inset-0 z-50 flex items-center justify-center bg-black/50"
      @click.self="showMappingDialog = false"
    >
      <div class="bg-card rounded-lg border shadow-lg w-full max-w-md p-6">
        <div class="flex items-center justify-between mb-4">
          <h2 class="text-lg font-semibold">添加渠道映射</h2>
          <button class="p-1 hover:bg-muted rounded" @click="showMappingDialog = false">
            <X class="h-5 w-5" />
          </button>
        </div>
        <form @submit.prevent="saveMapping">
          <div class="space-y-4">
            <div>
              <label class="block text-sm font-medium mb-1">选择渠道</label>
              <select
                v-model="mappingForm.channelId"
                class="w-full px-3 py-2 border rounded-md bg-background"
                required
              >
                <option :value="null" disabled>请选择渠道</option>
                <option v-for="channel in channels" :key="channel.id" :value="channel.id">
                  {{ channel.name }} ({{ channel.inputProtocol }})
                </option>
              </select>
            </div>
            <div>
              <label class="block text-sm font-medium mb-1">选择模型</label>
              <select
                v-model="mappingForm.channelModelId"
                class="w-full px-3 py-2 border rounded-md bg-background"
                :disabled="!mappingForm.channelId"
                required
              >
                <option :value="null" disabled>请选择模型</option>
                <option v-for="model in getSelectedChannelModels()" :key="model.id" :value="model.id">
                  {{ model.modelName }} (${{ model.inputPrice }}/${{ model.outputPrice }} per M)
                </option>
              </select>
            </div>
            <div>
              <label class="block text-sm font-medium mb-1">优先级</label>
              <input
                v-model.number="mappingForm.priority"
                type="number"
                class="w-full px-3 py-2 border rounded-md bg-background"
                placeholder="0"
              />
              <p class="text-xs text-muted-foreground mt-1">数字越小优先级越高</p>
            </div>
          </div>
          <div class="flex justify-end gap-2 mt-6">
            <button
              type="button"
              class="px-4 py-2 border rounded-md hover:bg-muted transition-colors"
              @click="showMappingDialog = false"
            >
              取消
            </button>
            <button
              type="submit"
              class="px-4 py-2 bg-primary text-primary-foreground rounded-md hover:bg-primary/90 transition-colors"
              :disabled="!mappingForm.channelModelId"
            >
              添加
            </button>
          </div>
        </form>
      </div>
    </div>
  </div>
</template>
