<script setup lang="ts">
import { ref } from 'vue';
import { useRouter } from 'vue-router';
import { useAuthStore } from '@/stores/auth';

const router = useRouter();
const authStore = useAuthStore();

const loading = ref(false);
const errorMessage = ref('');

// API 基础地址
const API_BASE = import.meta.env.VITE_API_BASE || '';

const handleLogin = () => {
  loading.value = true;
  // 重定向到 OIDC 登录
  window.location.href = `${API_BASE}/auth/login`;
};

// 检查 URL 中是否有 token 或 error（从 OIDC 回调返回）
const urlParams = new URLSearchParams(window.location.search);
const token = urlParams.get('token');
const error = urlParams.get('error');

if (error) {
  errorMessage.value = decodeURIComponent(error);
  // 清除 URL 中的 error
  window.history.replaceState({}, '', '/login');
}

if (token) {
  authStore.setToken(token);
  authStore.fetchUser().then(() => {
    router.push('/');
  });
  // 清除 URL 中的 token
  window.history.replaceState({}, '', '/');
}
</script>

<template>
  <div class="min-h-screen flex items-center justify-center bg-background">
    <div class="w-full max-w-md p-8">
      <div class="text-center mb-8">
        <div class="w-16 h-16 rounded-2xl bg-primary mx-auto flex items-center justify-center mb-4">
          <span class="text-primary-foreground font-bold text-2xl">LLM</span>
        </div>
        <h1 class="text-2xl font-bold text-foreground">LLM API Gateway</h1>
        <p class="text-muted-foreground mt-2">大模型 API 分发服务</p>
      </div>

      <div class="bg-card rounded-lg border p-6 shadow-sm">
        <h2 class="text-lg font-semibold text-center mb-6">登录</h2>
        
        <div v-if="errorMessage" class="mb-4 p-3 bg-destructive/10 border border-destructive/20 rounded-md">
          <p class="text-sm text-destructive">{{ errorMessage }}</p>
        </div>
        
        <button
          class="w-full flex items-center justify-center gap-2 px-4 py-3 bg-primary text-primary-foreground rounded-md font-medium hover:bg-primary/90 transition-colors disabled:opacity-50"
          :disabled="loading"
          @click="handleLogin"
        >
          <svg v-if="loading" class="animate-spin h-5 w-5" viewBox="0 0 24 24">
            <circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4" fill="none" />
            <path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
          </svg>
          <span>{{ loading ? '登录中...' : '使用 OIDC 登录' }}</span>
        </button>

        <p class="text-xs text-muted-foreground text-center mt-4">
          首次登录将自动创建账户
        </p>
      </div>

      <p class="text-xs text-muted-foreground text-center mt-6">
        Powered by Cloudflare Workers
      </p>
    </div>
  </div>
</template>
