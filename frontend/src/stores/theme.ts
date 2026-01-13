import { defineStore } from 'pinia';
import { ref, watch } from 'vue';

export const useThemeStore = defineStore('theme', () => {
  const isDark = ref(localStorage.getItem('theme') === 'dark');

  watch(isDark, (value) => {
    localStorage.setItem('theme', value ? 'dark' : 'light');
    document.documentElement.classList.toggle('dark', value);
  }, { immediate: true });

  function toggle() {
    isDark.value = !isDark.value;
  }

  return {
    isDark,
    toggle,
  };
});
