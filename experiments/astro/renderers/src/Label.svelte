<script>
  import { onMount } from 'svelte';
  import { announce } from './lifecycle.js';
  let { code, title, children } = $props();
  let text = $state('');
  onMount(() => announce(code));
</script>

<article data-card={code}>
  <h3>{title}</h3>
  <label>{@render children()}<input maxlength="18" bind:value={text} /></label>
  <output aria-live="polite">{text.length} / 18</output>
</article>
