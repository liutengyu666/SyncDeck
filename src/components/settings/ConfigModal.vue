<template>
  <Teleport to="body">
    <Transition name="modal">
      <div v-if="visible" class="modal-overlay" @click.self="handleClose">
        <div class="modal-panel">
          <header class="modal-header">
            <h2>{{ title }}</h2>
            <button class="btn-close" @click="handleClose">
              <X :size="18" :stroke-width="1.5" />
            </button>
          </header>
          <div class="modal-body">
            <slot />
          </div>
          <footer class="modal-footer">
            <button class="btn-cancel" @click="handleClose">取消</button>
            <button class="btn-save" @click="handleSave">
              <Check :size="16" :stroke-width="1.5" />
              <span>保存</span>
            </button>
          </footer>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<script setup lang="ts">
import { X, Check } from 'lucide-vue-next'

defineProps<{
  visible: boolean
  title: string
}>()

const emit = defineEmits<{
  (e: 'close'): void
  (e: 'save'): void
}>()

function handleClose() {
  emit('close')
}

function handleSave() {
  emit('save')
}
</script>

<style lang="less" scoped>
@import '@/styles/variables.less';

.modal-overlay {
  position: fixed;
  inset: 0;
  background: rgba(58, 53, 47, 0.35);
  backdrop-filter: blur(6px);
  -webkit-backdrop-filter: blur(6px);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: @z-settings;
  padding: @space-lg;
}

.modal-panel {
  width: 400px;
  max-width: 100%;
  max-height: 85vh;
  background: @color-bg-card;
  border: 1px solid @color-border;
  border-radius: @radius-lg;
  box-shadow: @shadow-elevated;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.modal-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: @space-lg @space-xl @space-md;
  flex-shrink: 0;

  h2 {
    font-size: @font-size-lg;
    font-weight: 700;
    color: @color-text-primary;
  }
}

.btn-close {
  width: 32px;
  height: 32px;
  border-radius: @radius-full;
  display: flex;
  align-items: center;
  justify-content: center;
  color: @color-text-muted;
  transition: all @transition-fast;

  &:hover {
    background: @color-surface;
    color: @color-text-primary;
  }
}

.modal-body {
  flex: 1;
  overflow-y: auto;
  padding: 0 @space-xl @space-lg;
  -webkit-overflow-scrolling: touch;
}

.modal-footer {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: @space-sm;
  padding: @space-md @space-xl;
  border-top: 1px solid @color-border;
  flex-shrink: 0;
}

.btn-cancel {
  padding: @space-sm @space-lg;
  border-radius: @radius-sm;
  font-size: @font-size-sm;
  color: @color-text-muted;
  transition: all @transition-fast;

  &:hover {
    color: @color-text-primary;
    background: @color-surface;
  }
}

.btn-save {
  display: flex;
  align-items: center;
  gap: @space-xs;
  padding: @space-sm @space-lg;
  border-radius: @radius-sm;
  font-size: @font-size-sm;
  font-weight: 600;
  background: @color-accent;
  color: @color-bg-card;
  transition: all @transition-fast;

  &:hover {
    background: @color-accent-hover;
  }
}

// ===== Transition =====
.modal-enter-active,
.modal-leave-active {
  transition: opacity 250ms ease;
  .modal-panel {
    transition: transform 250ms cubic-bezier(0.25, 0.8, 0.25, 1),
                opacity 250ms ease;
  }
}

.modal-enter-from,
.modal-leave-to {
  opacity: 0;
  .modal-panel {
    transform: translateY(16px) scale(0.97);
    opacity: 0;
  }
}
</style>
