<template>
  <div v-if="display" class="goods-shop-row">
    <img
      v-if="display.platform"
      class="goods-shop-logo"
      :src="display.platform.logo"
      :alt="`${display.platform.label} logo`"
    />
    <a
      v-if="display.url"
      class="goods-shop-link"
      :href="display.url"
      target="_blank"
      rel="noopener noreferrer"
      :aria-label="`${display.name}（在新窗口打开）`"
    >{{ display.name }}</a>
    <span v-else class="goods-shop-name">{{ display.name }}</span>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { resolveShopDisplay } from '@/utils/shopPlatforms'

/**
 * 谷子详情里的店铺行。移动端抽屉与桌面详情共用，避免两份重复的
 * DOM 与 CSS 漂移（此前 `.mobile-shop-*` / `.desktop-shop-*` 各写一份）。
 */
const props = defineProps<{
  detail: {
    shop_platform?: string | null
    shop_name?: string | null
    shop_url?: string | null
  } | null
}>()

const display = computed(() => (props.detail ? resolveShopDisplay(props.detail as any) : null))
</script>

<style scoped>
.goods-shop-row {
  display: flex;
  align-items: center;
  gap: 6px;
  /* 长店铺名要能省略而不是把父容器撑开 */
  min-width: 0;
  max-width: 100%;
}

.goods-shop-logo {
  width: 16px;
  height: 16px;
  flex: none;
  display: block;
}

.goods-shop-link,
.goods-shop-name {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.goods-shop-link {
  color: var(--primary-gold-dark, #b8941f);
  text-decoration: none;
}

.goods-shop-link:hover,
.goods-shop-link:focus-visible {
  text-decoration: underline;
}
</style>
