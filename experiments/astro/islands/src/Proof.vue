<script setup>
import { ref, onMounted, onUnmounted } from 'vue';

const props = defineProps({ ink: String, label: String });
const selected = ref(false);
const control = ref();
onMounted(() => {
  control.value.dataset.live = props.ink;
  document.dispatchEvent(new CustomEvent('ink:mount', { detail: props.ink }));
});
onUnmounted(() => document.dispatchEvent(new CustomEvent('ink:dispose', { detail: props.ink })));
</script>

<template>
  <form ref="control" action="/guide/" :data-ink="ink" @submit.prevent="selected = !selected">
    <span>{{ label }}</span>
    <button :aria-pressed="selected">{{ selected ? 'Added' : 'Add' }}</button>
  </form>
</template>
