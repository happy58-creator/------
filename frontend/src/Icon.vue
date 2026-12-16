<script setup lang="ts">
import { computed } from "vue";
import { ICONS } from "./icons";
const props = defineProps<{ n: string; size?: string }>();
const body = computed(() => ICONS[props.n] ?? ICONS["dot"]);
</script>

<template>
  <svg class="ic" :style="size ? { width: size, height: size } : undefined" viewBox="0 0 24 24" fill="none"
       stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"
       v-html="body" />
</template>
