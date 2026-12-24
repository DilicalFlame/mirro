<script lang="ts">let { words = true, href = '/' }: { words?: boolean; href?: string } = $props()</script>
<a {href} aria-label="Mirro"><img src="/logo.svg" alt="" width="24" height="24" />{#if words}Mirro{/if}</a>
<style>a{display:inline-flex;align-items:center;gap:9px;font-weight:600;font-size:17px;color:var(--ink)}a:hover{text-decoration:none}</style>
