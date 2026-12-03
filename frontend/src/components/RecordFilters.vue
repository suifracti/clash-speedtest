<script setup lang="ts">
import UiSelect from './UiSelect.vue'
defineProps<{reports:boolean}>()
const source=defineModel<string>('source',{required:true})
const day=defineModel<string>('day',{required:true})
const issues=defineModel<boolean>('issues',{required:true})
function clear(){source.value='';day.value='';issues.value=false}
</script>
<template>
 <div class="record-filters" aria-label="已读记录筛选">
  <label>来源<UiSelect v-model="source" aria-label="记录来源"><option value="">全部来源</option><option value="batch">手动延迟批次</option><option value="round">手动检测轮次</option><option v-if="reports" value="monitor">持续监测</option><option v-if="reports" value="auto">自动精选</option></UiSelect></label>
  <label>日期<input v-model="day" type="date" aria-label="记录日期（上海时间）"></label>
  <label class="check-field"><input v-model="issues" type="checkbox">仅看已知异常</label>
  <button v-if="source||day||issues" class="text-button" @click="clear">清除筛选</button>
 </div>
</template>
<style scoped>
.record-filters,.record-filters label{display:flex;align-items:center;flex-wrap:wrap;gap:8px}.record-filters{gap:12px 20px;margin:0 0 16px}.record-filters label{font-size:12px;color:var(--cst-muted)}.record-filters input[type=date]{max-width:100%;color:var(--cst-text)}
</style>
