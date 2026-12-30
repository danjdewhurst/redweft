<script>
  import Label from '../src/Label.svelte';
  let { code, title, detail } = $props();
</script>

<Label {code} {title}><strong>{detail}</strong></Label>
