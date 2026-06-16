<template>
  <div class="file-tree">
    <TreeNode
      v-for="node in tree"
      :key="node.path"
      :node="node"
      :depth="0"
      :active-id="activeId"
      @select="$emit('select', $event)"
      @contextmenu="(node, event) => $emit('contextmenu', node, event)"
    />
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import TreeNode from './TreeNode.vue'
import { buildFileTree } from '@/utils/tree'
import type { TreeNode as TreeNodeType } from '@/utils/tree'
import type { NoteSource } from '@/types'

const props = defineProps<{
  notes: NoteSource[]
  activeId?: string
}>()

defineEmits<{
  (e: 'select', id: string): void
  (e: 'contextmenu', node: TreeNodeType, event: { x: number; y: number }): void
}>()

const tree = computed(() => buildFileTree(props.notes))
</script>

<style lang="less" scoped>
.file-tree {
  padding: 0;
}
</style>
