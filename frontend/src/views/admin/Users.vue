<script setup lang="ts">
import { ref, onMounted } from 'vue';
import { api } from '@/api/client';
import { formatDate } from '@/lib/utils';
import { Users, Shield, DollarSign } from 'lucide-vue-next';

const loading = ref(true);
const users = ref<any[]>([]);
const error = ref<string | null>(null);
const editingUser = ref<any>(null);

onMounted(async () => {
  await loadUsers();
});

async function loadUsers() {
  loading.value = true;
  try {
    users.value = await api.get('/admin/users');
  } catch (e) {
    error.value = e instanceof Error ? e.message : '加载失败';
  } finally {
    loading.value = false;
  }
}

async function updateQuota(userId: number, quota: number) {
  try {
    await api.put(`/admin/users/${userId}/quota`, { dailyQuota: quota });
    await loadUsers();
    editingUser.value = null;
  } catch (e) {
    error.value = e instanceof Error ? e.message : '更新失败';
  }
}

async function toggleAdmin(userId: number, isAdmin: boolean) {
  if (!confirm(isAdmin ? '确定要设置为管理员吗？' : '确定要取消管理员权限吗？')) return;
  try {
    await api.put(`/admin/users/${userId}/admin`, { isAdmin });
    await loadUsers();
  } catch (e) {
    error.value = e instanceof Error ? e.message : '更新失败';
  }
}

function startEditQuota(user: any) {
  editingUser.value = { ...user };
}

function cancelEdit() {
  editingUser.value = null;
}
</script>

<template>
  <div>
    <div class="flex items-center gap-3 mb-6">
      <Users class="h-6 w-6" />
      <h1 class="text-2xl font-bold">用户管理</h1>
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
            <th class="text-left p-3 text-sm font-medium text-muted-foreground">用户</th>
            <th class="text-left p-3 text-sm font-medium text-muted-foreground">邮箱</th>
            <th class="text-left p-3 text-sm font-medium text-muted-foreground">角色</th>
            <th class="text-left p-3 text-sm font-medium text-muted-foreground">每日配额</th>
            <th class="text-left p-3 text-sm font-medium text-muted-foreground">今日已用</th>
            <th class="text-left p-3 text-sm font-medium text-muted-foreground">注册时间</th>
            <th class="text-right p-3 text-sm font-medium text-muted-foreground">操作</th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="user in users"
            :key="user.id"
            class="border-b last:border-0 hover:bg-muted/50"
          >
            <td class="p-3">
              <div class="flex items-center gap-2">
                <div class="w-8 h-8 rounded-full bg-primary/10 flex items-center justify-center">
                  <span class="text-sm font-medium text-primary">
                    {{ (user.name || user.email || 'U')[0].toUpperCase() }}
                  </span>
                </div>
                <span class="font-medium">{{ user.name || '未设置' }}</span>
              </div>
            </td>
            <td class="p-3 text-sm">{{ user.email || '-' }}</td>
            <td class="p-3">
              <span
                :class="[
                  'inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs font-medium',
                  user.isAdmin
                    ? 'bg-purple-100 text-purple-800 dark:bg-purple-900 dark:text-purple-200'
                    : 'bg-gray-100 text-gray-800 dark:bg-gray-800 dark:text-gray-200',
                ]"
              >
                <Shield v-if="user.isAdmin" class="h-3 w-3" />
                {{ user.isAdmin ? '管理员' : '用户' }}
              </span>
            </td>
            <td class="p-3">
              <div v-if="editingUser?.id === user.id" class="flex items-center gap-2">
                <input
                  v-model.number="editingUser.dailyQuota"
                  type="number"
                  step="0.01"
                  class="w-24 px-2 py-1 text-sm border rounded bg-background"
                />
                <button
                  class="text-xs text-primary hover:underline"
                  @click="updateQuota(user.id, editingUser.dailyQuota)"
                >
                  保存
                </button>
                <button
                  class="text-xs text-muted-foreground hover:underline"
                  @click="cancelEdit"
                >
                  取消
                </button>
              </div>
              <button
                v-else
                class="flex items-center gap-1 text-sm hover:text-primary transition-colors"
                @click="startEditQuota(user)"
              >
                <DollarSign class="h-3 w-3" />
                {{ user.dailyQuota?.toFixed(2) || '0.00' }}
              </button>
            </td>
            <td class="p-3 text-sm">
              ${{ user.dailyUsed?.toFixed(4) || '0.0000' }}
            </td>
            <td class="p-3 text-sm text-muted-foreground">
              {{ formatDate(user.createdAt) }}
            </td>
            <td class="p-3 text-right">
              <button
                :class="[
                  'text-xs px-2 py-1 rounded transition-colors',
                  user.isAdmin
                    ? 'text-destructive hover:bg-destructive/10'
                    : 'text-primary hover:bg-primary/10',
                ]"
                @click="toggleAdmin(user.id, !user.isAdmin)"
              >
                {{ user.isAdmin ? '取消管理员' : '设为管理员' }}
              </button>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  </div>
</template>
