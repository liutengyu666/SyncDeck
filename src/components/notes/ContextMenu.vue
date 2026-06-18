<template>
  <Teleport to="body">
    <div
      v-if="visible"
      class="context-menu-overlay"
      @click="close"
      @contextmenu.prevent="close"
      @wheel="close"
    >
      <div
        ref="menuEl"
        class="context-menu"
        :style="{ left: pos.x + 'px', top: pos.y + 'px' }"
      >
        <div
          v-for="item in items"
          :key="item.label"
          class="context-menu-item"
          :class="{ danger: item.danger }"
          @click.stop="item.action(); close()"
        >
          <span v-if="item.icon" class="context-menu-icon">{{ item.icon }}</span>
          <span class="context-menu-label">{{ item.label }}</span>
        </div>
      </div>
    </div>
  </Teleport>
</template>

<script setup lang="ts">
import { ref, reactive } from 'vue'

export interface ContextMenuItem {
  label: string
  icon?: string
  danger?: boolean
  action: () => void
}

const visible = ref(false)
const pos = reactive({ x: 0, y: 0 })
const items = ref<ContextMenuItem[]>([])
const menuEl = ref<HTMLElement | null>(null)
void menuEl // used by template ref="menuEl"

function open(event: MouseEvent | { x: number; y: number }, menuItems: ContextMenuItem[]) {
  items.value = menuItems
  // Position: clamp to viewport edges
  const vw = window.innerWidth
  const vh = window.innerHeight
  const menuW = 160
  const menuH = menuItems.length * 38 + 8

  pos.x = Math.min(event.x, vw - menuW - 8)
  pos.y = Math.min(event.y, vh - menuH - 8)
  visible.value = true
}

function close() {
  visible.value = false
}

defineExpose({ open, close })
</script>

<style lang="less" scoped>
@import '@/styles/variables.less';

.context-menu-overlay {
  position: fixed;
  inset: 0;
  z-index: @z-overlay;
  background: transparent;
}

.context-menu {
  position: fixed;
  min-width: 140px;
  padding: 4px;
  background: @color-bg-card;
  border: 1px solid @color-border;
  border-radius: @radius-sm;
  box-shadow: @shadow-elevated;
  z-index: @z-overlay + 1;
  animation: menu-in 120ms ease;
}

@keyframes menu-in {
  from {
    opacity: 0;
    transform: scale(0.92);
  }
  to {
    opacity: 1;
    transform: scale(1);
  }
}

.context-menu-item {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 12px;
  border-radius: 4px;
  cursor: pointer;
  font-size: @font-size-sm;
  color: @color-text-primary;
  transition: background @transition-fast;

  &:hover {
    background: @color-surface;
  }

  &.danger {
    color: @color-danger;

    &:hover {
      background: rgba(168, 92, 80, 0.10);
    }
  }
}

.context-menu-icon {
  font-size: 14px;
  width: 18px;
  text-align: center;
}

.context-menu-label {
  white-space: nowrap;
}
</style>
