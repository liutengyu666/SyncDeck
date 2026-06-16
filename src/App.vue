<template>
  <AppLayout />
</template>

<script setup lang="ts">
import { onMounted } from 'vue'
import AppLayout from '@/components/layout/AppLayout.vue'
import { runStartupImport } from '@/services/startup'

onMounted(() => {
  runStartupImport()
})
</script>
