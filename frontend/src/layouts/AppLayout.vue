<script setup lang="ts">
import { ref } from 'vue';
import { RouterLink, RouterView, useRoute } from 'vue-router';
import { useAuthStore } from '@/stores/auth';
import { useThemeStore } from '@/stores/theme';
import {
  LayoutDashboard,
  Settings,
  Store,
  Radio,
  Key,
  FileText,
  Users,
  Globe,
  ChevronLeft,
  ChevronRight,
  LogOut,
  Moon,
  Sun,
  Menu,
} from 'lucide-vue-next';

const route = useRoute();
const authStore = useAuthStore();
const themeStore = useThemeStore();

const collapsed = ref(false);
const mobileMenuOpen = ref(false);

const navigation = [
  { name: '仪表盘', icon: LayoutDashboard, href: '/' },
  { name: '配置管理', icon: Settings, href: '/configs' },
  { name: '配置广场', icon: Store, href: '/plaza' },
  { name: '渠道管理', icon: Radio, href: '/channels' },
  { name: 'API Key', icon: Key, href: '/api-keys' },
  { name: '请求日志', icon: FileText, href: '/logs' },
];

const adminNavigation = [
  { name: '用户管理', icon: Users, href: '/admin/users' },
  { name: '公共渠道', icon: Globe, href: '/admin/channels' },
];

const isActive = (href: string) => {
  if (href === '/') return route.path === '/';
  return route.path.startsWith(href);
};

const toggleSidebar = () => {
  collapsed.value = !collapsed.value;
};

const toggleMobileMenu = () => {
  mobileMenuOpen.value = !mobileMenuOpen.value;
};

const handleLogout = () => {
  authStore.logout();
  window.location.href = '/auth/logout';
};
</script>

<template>
  <div class="flex h-screen bg-background">
    <!-- Mobile menu button -->
    <button
      class="lg:hidden fixed top-4 left-4 z-50 p-2 rounded-md bg-background border"
      @click="toggleMobileMenu"
    >
      <Menu class="h-5 w-5" />
    </button>

    <!-- Sidebar -->
    <aside
      :class="[
        'fixed inset-y-0 left-0 z-40 flex flex-col bg-sidebar border-r transition-all duration-300',
        collapsed ? 'w-16' : 'w-64',
        mobileMenuOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0',
      ]"
    >
      <!-- Logo -->
      <div class="flex items-center h-16 px-4 border-b">
        <div class="flex items-center gap-2">
          <div class="w-8 h-8 rounded-lg bg-primary flex items-center justify-center">
            <span class="text-primary-foreground font-bold text-sm">LLM</span>
          </div>
          <span v-if="!collapsed" class="font-semibold text-sidebar-foreground">
            API Gateway
          </span>
        </div>
      </div>

      <!-- Navigation -->
      <nav class="flex-1 overflow-y-auto py-4">
        <ul class="space-y-1 px-2">
          <li v-for="item in navigation" :key="item.href">
            <RouterLink
              :to="item.href"
              :class="[
                'flex items-center gap-3 px-3 py-2 rounded-md text-sm font-medium transition-colors',
                isActive(item.href)
                  ? 'bg-sidebar-accent text-sidebar-accent-foreground'
                  : 'text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground',
              ]"
              @click="mobileMenuOpen = false"
            >
              <component :is="item.icon" class="h-5 w-5 flex-shrink-0" />
              <span v-if="!collapsed">{{ item.name }}</span>
            </RouterLink>
          </li>
        </ul>

        <!-- Admin section -->
        <div v-if="authStore.isAdmin" class="mt-6">
          <div v-if="!collapsed" class="px-4 py-2 text-xs font-semibold text-muted-foreground uppercase">
            管理员
          </div>
          <div v-else class="mx-2 my-2 border-t" />
          <ul class="space-y-1 px-2">
            <li v-for="item in adminNavigation" :key="item.href">
              <RouterLink
                :to="item.href"
                :class="[
                  'flex items-center gap-3 px-3 py-2 rounded-md text-sm font-medium transition-colors',
                  isActive(item.href)
                    ? 'bg-sidebar-accent text-sidebar-accent-foreground'
                    : 'text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground',
                ]"
                @click="mobileMenuOpen = false"
              >
                <component :is="item.icon" class="h-5 w-5 flex-shrink-0" />
                <span v-if="!collapsed">{{ item.name }}</span>
              </RouterLink>
            </li>
          </ul>
        </div>
      </nav>

      <!-- Footer -->
      <div class="border-t p-2">
        <!-- Theme toggle -->
        <button
          class="flex items-center gap-3 w-full px-3 py-2 rounded-md text-sm font-medium text-sidebar-foreground hover:bg-sidebar-accent transition-colors"
          @click="themeStore.toggle"
        >
          <Moon v-if="themeStore.isDark" class="h-5 w-5" />
          <Sun v-else class="h-5 w-5" />
          <span v-if="!collapsed">{{ themeStore.isDark ? '深色模式' : '浅色模式' }}</span>
        </button>

        <!-- Collapse toggle (desktop only) -->
        <button
          class="hidden lg:flex items-center gap-3 w-full px-3 py-2 rounded-md text-sm font-medium text-sidebar-foreground hover:bg-sidebar-accent transition-colors"
          @click="toggleSidebar"
        >
          <ChevronLeft v-if="!collapsed" class="h-5 w-5" />
          <ChevronRight v-else class="h-5 w-5" />
          <span v-if="!collapsed">收起侧边栏</span>
        </button>

        <!-- User info & logout -->
        <div class="mt-2 pt-2 border-t">
          <div v-if="!collapsed" class="px-3 py-2 text-sm text-muted-foreground truncate">
            {{ authStore.user?.email || authStore.user?.name || '用户' }}
          </div>
          <button
            class="flex items-center gap-3 w-full px-3 py-2 rounded-md text-sm font-medium text-destructive hover:bg-destructive/10 transition-colors"
            @click="handleLogout"
          >
            <LogOut class="h-5 w-5" />
            <span v-if="!collapsed">退出登录</span>
          </button>
        </div>
      </div>
    </aside>

    <!-- Mobile overlay -->
    <div
      v-if="mobileMenuOpen"
      class="fixed inset-0 z-30 bg-black/50 lg:hidden"
      @click="mobileMenuOpen = false"
    />

    <!-- Main content -->
    <main
      :class="[
        'flex-1 overflow-auto transition-all duration-300',
        collapsed ? 'lg:ml-16' : 'lg:ml-64',
      ]"
    >
      <div class="p-6 pt-16 lg:pt-6">
        <RouterView />
      </div>
    </main>
  </div>
</template>
