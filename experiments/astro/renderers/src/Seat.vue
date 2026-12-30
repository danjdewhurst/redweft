<script setup>
import { onMounted, onUnmounted, ref } from 'vue';
import { announce } from './lifecycle.js';
const props = defineProps({ code: String, title: String });
const saved = ref(false);
let dispose;
onMounted(() => { dispose = announce(props.code); });
onUnmounted(() => dispose?.());
</script>

<template>
  <article :data-card="code">
    <h3>{{ title }}</h3>
    <slot />
    <button type="button" :aria-pressed="saved" @click="saved = !saved">{{ saved ? 'Saved' : 'Save' }}</button>
  </article>
</template>
