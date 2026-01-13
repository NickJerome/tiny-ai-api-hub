<script setup lang="ts">
import { ref, onMounted } from 'vue';
import { api } from '@/api/client';
import { Store, Download, Layers } from 'lucide-vue-next';

const loading = ref(true);
const configs = ref<any[]>([]);
const error = ref<string | null>(null);
const importing = ref<number | null>(null);

onMounted(async () => {
  await loadConfigs();
});

async function loadConfigs() {
  loading.value = true;
  try {
    configs.value = await api.get('/plaza/configs');
  } catch (e) {
    error.value = e instanceof Error ? e.message : '加载失败';
  } finally {
    loading.value = false;
  }
}

async function importConfig(id: number) {
  importing.value = id;
  try {
    const result = await api.post<{message?: string}>(`/plaza/configs/${id}/import`, {});
    alert(result.message || '导入成功');
    await loadConfigs();
  } catch (e) {
    error.value = e instanceof Error ? e.message : '导入失败';
  } finally {
    importing.value = null;
  }
}
</script>

<template>
  <div>
    <div class="flex items-center gap-3 mb-6">
      <Store class="h-6 w-6" />
      <h1 class="text-2xl font-bold">配置广场</h1>
    </div>

    <p class="text-muted-foreground mb-6">
      浏览其他用户公开的配置，导入后绑定自己的渠道即可使用
    </p>

    <div v-if="loading" class="flex items-center justify-center py-12">
      <div class="animate-spin rounded-full h-8 w-8 border-b-2 border-primary"></div>
    </div>

    <div v-else-if="error" class="bg-destructive/10 text-destructive p-4 rounded-lg mb-4">
      {{ error }}
    </div>

    <div v-else class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
      <div
        v-for="config in configs"
        :key="config.id"
        class="bg-card rounded-lg border p-4 hover:shadow-md transition-shadow"
      >
        <h3 class="font-semibold text-lg mb-1">{{ config.name }}</h3>
        <p class="text-sm text-muted-foreground mb-3">by {{ config.ownerName || '匿名' }}</p>
        
        <p v-if="config.description" class="text-sm text-muted-foreground mb-3 line-clamp-2">
          {{ config.description }}
        </p>

        <div class="flex items-center justify-between">
          <div class="flex items-center gap-1.5 text-sm text-muted-foreground">
            <Layers class="h-4 w-4" />
            <span>{{ config.modelCount ?? 0 }} 个模型</span>
          </div>
          <button
            class="flex items-center gap-1.5 px-3 py-1.5 text-sm bg-primary text-primary-foreground rounded-md hover:bg-primary/90 transition-colors disabled:opacity-50"
            :disabled="importing === config.id"
            @click="importConfig(config.id)"
          >
            <Download class="h-4 w-4" />
            {{ importing === config.id ? '导入中...' : '导入' }}
          </button>
        </div>
      </div>

      <div v-if="configs.length === 0" class="col-span-full text-center py-12 text-muted-foreground">
        暂无公开配置
      </div>
    </div>
  </div>
</template>
