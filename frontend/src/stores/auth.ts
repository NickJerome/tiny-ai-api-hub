import { defineStore } from 'pinia';
import { ref, computed } from 'vue';

interface User {
  id: number;
  email: string;
  name: string;
  isAdmin: boolean;
  dailyQuota: number;
  dailyUsed: number;
}

// API 基础地址
const API_BASE = import.meta.env.VITE_API_BASE || '';

export const useAuthStore = defineStore('auth', () => {
  const user = ref<User | null>(null);
  const token = ref<string | null>(localStorage.getItem('token'));

  const isAuthenticated = computed(() => !!token.value);
  const isAdmin = computed(() => user.value?.isAdmin ?? false);

  async function fetchUser() {
    if (!token.value) return;

    try {
      const response = await fetch(`${API_BASE}/admin/me`, {
        headers: {
          Authorization: `Bearer ${token.value}`,
        },
      });

      if (response.ok) {
        user.value = await response.json();
      } else {
        logout();
      }
    } catch {
      logout();
    }
  }

  function setToken(newToken: string) {
    token.value = newToken;
    localStorage.setItem('token', newToken);
  }

  function logout() {
    user.value = null;
    token.value = null;
    localStorage.removeItem('token');
  }

  // Initialize
  if (token.value) {
    fetchUser();
  }

  return {
    user,
    token,
    isAuthenticated,
    isAdmin,
    fetchUser,
    setToken,
    logout,
  };
});
