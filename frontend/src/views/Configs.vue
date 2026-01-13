<script setup lang="ts">
import { ref, onMounted } from 'vue';
import { useRouter } from 'vue-router';
import { api, type Config } from '@/api/client';
import { Plus, Globe, Lock, Trash2, Edit } from 'lucide-vue-next';

const router = useRouter();
const loading = ref(true);
const configs = ref<Config[]>([]);
const error = ref<string | null>(null);
const showCreateDialog = ref(false);

const newConfig = ref({
  name: '',
  description: '',
  isPublic: false,
});

onMounted(async () => {
  await loadConfigs();
});

async function loadConfigs() {
  loading.value = true;
  try {
    configs.value = await api.get<Config[]>('/admin/configs');
  } catch (e) {
    error.value = e instanceof Error ? e.message : '加载失败';
  } finally {
    loading.value = false;
  }
}

async function createConfig() {
  try {
    const config = await api.post<Config>('/admin/configs', newConfig.value);
    showCreateDialog.value = false;
    newConfig.value = { name: '', description: '', isPublic: false };
    router.push(`/configs/${config.id}`);
  } catch (e) {
    error.value = e instanceof Error ? e.message : '创建失败';
  }
}

async function deleteConfig(id: number) {
  if (!confirm('确定要删除这个配置吗？')) return;
  try {
    await api.delete(`/admin/configs/${id}`);
    await loadConfigs();
  } catch (e) {
    error.value = e instanceof Error ? e.message : '删除失败';
  }
}

function editConfig(id: number) {
  router.push(`/configs/${id}`);
}
</script>

<template>
  <div>
    <div class="flex items-center justify-between mb-6">
      <h1 class="text-2xl font-bold">配置管理</h1>
      <button
        class="flex items-center gap-2 px-4 py-2 bg-primary text-primary-foreground rounded-md font-medium hover:bg-primary/90 transition-colors"
        @click="showCreateDialog = true"
      >
        <Plus class="h-4 w-4" />
        新建配置
      </button>
    </div>

    <div v-if="loading" class="flex items-center justify-center py-12">
      <div class="animate-spin rounded-full h-8 w-8 border-b-2 border-primary"></div>
    </div>

    <div v-else-if="error" class="bg-destructive/10 text-destructive p-4 rounded-lg mb-4">
      {{ error }}
    </div>

    <div v-else class="grid gap-4">
      <div
        v-for="config in configs"
        :key="config.id"
        class="bg-card rounded-lg border p-4 hover:shadow-md transition-shadow"
      >
        <div class="flex items-start justify-between">
          <div class="flex-1">
            <div class="flex items-center gap-2 mb-2">
              <h3 class="font-semibold text-lg">{{ config.name }}</h3>
              <span
                :class="[
                  'inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs font-medium',
                  config.isPublic
                    ? 'bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-200'
                    : 'bg-gray-100 text-gray-800 dark:bg-gray-800 dark:text-gray-200',
                ]"
              >
                <Globe v-if="config.isPublic" class="h-3 w-3" />
                <Lock v-else class="h-3 w-3" />
                {{ config.isPublic ? '公开' : '私有' }}
              </span>
            </div>
            <p v-if="config.description" class="text-sm text-muted-foreground mb-2">
              {{ config.description }}
            </p>
            <div class="text-sm text-muted-foreground">
              {{ config.modelCount ?? config.models?.length ?? 0 }} 个虚拟模型
            </div>
          </div>
          <div class="flex items-center gap-2">
            <button
              class="p-2 hover:bg-muted rounded-md transition-colors"
              @click="editConfig(config.id)"
            >
              <Edit class="h-4 w-4" />
            </button>
            <button
              class="p-2 hover:bg-destructive/10 text-destructive rounded-md transition-colors"
              @click="deleteConfig(config.id)"
            >
              <Trash2 class="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>

      <div v-if="configs.length === 0" class="text-center py-12 text-muted-foreground">
        暂无配置，点击上方按钮创建
      </div>
    </div>

    <!-- Create dialog -->
    <div
      v-if="showCreateDialog"
      class="fixed inset-0 z-50 flex items-center justify-center bg-black/50"
      @click.self="showCreateDialog = false"
    >
      <div class="bg-card rounded-lg border shadow-lg w-full max-w-md p-6">
        <h2 class="text-lg font-semibold mb-4">新建配置</h2>
        <form @submit.prevent="createConfig">
          <div class="space-y-4">
            <div>
              <label class="block text-sm font-medium mb-1">名称</label>
              <input
                v-model="newConfig.name"
                type="text"
                class="w-full px-3 py-2 border rounded-md bg-background"
                required
              />
            </div>
            <div>
              <label class="block text-sm font-medium mb-1">描述</label>
              <textarea
                v-model="newConfig.description"
                class="w-full px-3 py-2 border rounded-md bg-background"
                rows="2"
              />
            </div>
            <div class="flex items-center gap-2">
              <input
                id="isPublic"
                v-model="newConfig.isPublic"
                type="checkbox"
                class="rounded"
              />
              <label for="isPublic" class="text-sm">公开到配置广场</label>
            </div>
            <p class="text-xs text-muted-foreground">
              输入/输出协议在虚拟模型级别配置
            </p>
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
