<template>
  <div class="app-layout">
    <!-- 顶部极简标题 -->
    <header class="app-header" v-if="route.name === 'review'">
      <h1 class="app-title serif">SyncDeck</h1>
    </header>

    <!-- 主内容区 -->
    <main class="app-main">
      <router-view />
    </main>

    <!-- 底部禅意导航栏 -->
    <nav class="tab-bar">
      <router-link to="/" class="tab-item" active-class="active">
        <BookHeart :size="22" :stroke-width="1.5" />
        <span class="tab-label">复习</span>
      </router-link>
      <router-link to="/notes" class="tab-item" active-class="active">
        <Library :size="22" :stroke-width="1.5" />
        <span class="tab-label">文库</span>
      </router-link>
      <router-link to="/settings" class="tab-item" active-class="active">
        <Settings2 :size="22" :stroke-width="1.5" />
        <span class="tab-label">设定</span>
      </router-link>
    </nav>
  </div>
</template>

<script setup lang="ts">
import { useRoute } from 'vue-router'
import { BookHeart, Library, Settings2 } from 'lucide-vue-next'

const route = useRoute()
</script>

<style lang="less" scoped>
@import '@/styles/variables.less';

.app-layout {
  width: 100%;
  height: 100%;
  display: flex;
  flex-direction: column;
  background-color: @color-bg;
  overflow: hidden;
}

// ===== 顶部极简标题 =====
.app-header {
  display: flex;
  justify-content: center;
  padding: @space-lg @space-lg 0;
  flex-shrink: 0;

  .app-title {
    font-size: @font-size-lg;
    color: @color-text-primary;
    letter-spacing: 0.05em;
    font-weight: 600;
  }
}

.serif {
  font-family: @font-family-serif;
}

// ===== 主内容区 =====
.app-main {
  flex: 1;
  overflow: hidden;
}

// ===== 底部禅意导航栏 =====
.tab-bar {
  display: flex;
  background: @color-bg-card;
  border-top: 1px solid @color-border;
  padding-bottom: env(safe-area-inset-bottom);
  flex-shrink: 0;
}

.tab-item {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: 12px 0;
  color: @color-text-muted;
  text-decoration: none;
  transition: all @transition-fast;

  &:hover {
    color: @color-text-secondary;
  }

  &.active {
    color: @color-text-primary;

    svg {
      transform: translateY(-2px);
      transition: transform @transition-fast;
    }
  }

  .tab-label {
    font-size: 11px;
    letter-spacing: 0.15em;
    font-weight: 500;
  }
}
</style>
