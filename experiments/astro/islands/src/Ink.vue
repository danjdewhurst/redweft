<script setup>
import { ref, onMounted, onUnmounted } from 'vue';

const props = defineProps({ ink: String, label: String, sheets: Number });
const count = ref(props.sheets);
const control = ref();
onMounted(() => {
  control.value.dataset.live = props.ink;
  document.dispatchEvent(new CustomEvent('ink:mount', { detail: props.ink }));
});
onUnmounted(() => document.dispatchEvent(new CustomEvent('ink:dispose', { detail: props.ink })));
</script>

<template>
  <form action="/guide/" ref="control" :data-ink="ink" @submit.prevent="count++">
    <input name="ink" type="hidden" :value="ink" />
    <span>{{ label }}</span>
    <button :aria-label="'Add a sheet of ' + label">+1</button>
    <output aria-live="polite">{{ count }}</output>
  </form>
</template>
