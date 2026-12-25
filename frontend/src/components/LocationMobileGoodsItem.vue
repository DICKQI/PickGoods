<template>
  <article
    class="location-mobile-goods-item"
    :class="{ 'is-selected': selected }"
    data-test="location-mobile-goods-item"
    role="button"
    tabindex="0"
    @click="emit('click', goods)"
    @keydown.enter.prevent="emit('click', goods)"
    @keydown.space.prevent="emit('click', goods)"
  >
    <div class="item-media">
      <SquarePaddedImage
        v-if="goods.main_photo"
        :src="goods.main_photo"
        :alt="goods.name"
        loading="lazy"
        class="item-thumb"
      />
      <div v-else class="item-thumb-placeholder" aria-hidden="true">
        {{ placeholderText }}
      </div>

      <span class="item-attr-tag" :class="tagClass">{{ tagText }}</span>

      <button
        class="item-select"
        :class="{ 'is-selected': selected }"
        data-test="location-mobile-goods-select"
        type="button"
        :aria-pressed="selected"
        :aria-label="selected ? '取消选择谷子' : '选择谷子'"
        @click.stop="emit('select', goods)"
      >
        <span v-if="selected" aria-hidden="true">✓</span>
      </button>

      <span v-if="goods.quantity > 1" class="item-quantity">x{{ goods.quantity }}</span>
    </div>

    <div class="item-body">
      <h3 class="item-name" :title="goods.name">{{ goods.name }}</h3>
      <p class="item-meta" :title="metaText">{{ metaText }}</p>
      <div class="item-footer">
        <span class="item-category" :style="categoryStyle" :title="goods.category.name">
          {{ goods.category.name }}
        </span>
        <span class="item-status">{{ statusLabel }}</span>
      </div>
    </div>
  </article>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import SquarePaddedImage from '@/components/SquarePaddedImage.vue'
import type { GoodsListItem, GoodsStatus } from '@/api/types'

const props = defineProps<{
  goods: GoodsListItem
  selected?: boolean
}>()

const emit = defineEmits<{
  click: [goods: GoodsListItem]
  select: [goods: GoodsListItem]
}>()

const statusLabelMap: Record<GoodsStatus, string> = {
  draft: '草稿',
  intended: '意向',
  in_cabinet: '在柜',
  outdoor: '外带',
  sold: '已出',
}

const statusLabel = computed(() => statusLabelMap[props.goods.status])
const tagText = computed(() => (props.goods.is_official ? '官谷' : '同人'))
const tagClass = computed(() => (props.goods.is_official ? 'is-official' : 'is-unofficial'))
const characterNames = computed(() =>
  props.goods.characters.map((character) => character.name).filter(Boolean).join('、'),
)
const metaText = computed(() =>
  [props.goods.ip.name, characterNames.value].filter(Boolean).join(' · '),
)
const categoryColor = computed(() => props.goods.category.color_tag || '#D4AF37')
const categoryStyle = computed(() => {
  const color = categoryColor.value
  return {
    color,
    backgroundColor: `${color}14`,
    borderColor: `${color}30`,
  }
})
const placeholderText = computed(() => props.goods.name.trim().slice(0, 1) || '谷')
</script>

<style scoped>
.location-mobile-goods-item {
  position: relative;
  display: flex;
  flex-direction: column;
  min-width: 0;
  overflow: hidden;
  border: 1px solid rgba(212, 175, 55, 0.18);
  border-radius: 16px;
  background: #ffffff;
  box-shadow: 0 6px 16px rgba(15, 23, 42, 0.05);
  cursor: pointer;
  outline: none;
  touch-action: manipulation;
  -webkit-tap-highlight-color: transparent;
  transition:
    border-color 0.18s ease,
    box-shadow 0.18s ease,
    transform 0.18s ease;
}

.location-mobile-goods-item:active {
  transform: scale(0.985);
}

.location-mobile-goods-item:focus-visible {
  border-color: rgba(212, 175, 55, 0.62);
  box-shadow: 0 0 0 3px rgba(212, 175, 55, 0.16);
}

.location-mobile-goods-item.is-selected {
  border-color: rgba(212, 175, 55, 0.72);
  box-shadow:
    0 0 0 2px rgba(212, 175, 55, 0.22),
    0 8px 18px rgba(178, 132, 20, 0.1);
}

.item-media {
  position: relative;
  width: 100%;
  aspect-ratio: 1;
  overflow: hidden;
  background: linear-gradient(135deg, #f8fafc, #eef2f7);
}

.item-media :deep(.square-padded-image) {
  width: 100%;
  height: 100%;
  aspect-ratio: auto;
  background: #ffffff;
}

.item-media :deep(.square-padded-image__media),
.item-media :deep(.square-padded-image__placeholder) {
  width: 100%;
  height: 100%;
}

.item-thumb-placeholder {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  height: 100%;
  background:
    radial-gradient(circle at 30% 20%, rgba(255, 248, 230, 0.98), transparent 55%),
    #f1f5f9;
  color: #9a6f09;
  font-size: 28px;
  font-weight: 900;
}

.item-attr-tag {
  position: absolute;
  top: 8px;
  left: 8px;
  z-index: 2;
  display: inline-flex;
  align-items: center;
  max-width: calc(100% - 46px);
  min-height: 20px;
  padding: 2px 7px;
  overflow: hidden;
  border: 1px solid rgba(255, 255, 255, 0.46);
  border-radius: 999px;
  font-size: 10px;
  font-weight: 800;
  line-height: 1;
  text-overflow: ellipsis;
  white-space: nowrap;
  backdrop-filter: blur(10px) saturate(1.24);
  -webkit-backdrop-filter: blur(10px) saturate(1.24);
  box-shadow: 0 4px 10px rgba(15, 23, 42, 0.1);
}

.item-attr-tag.is-official {
  background: rgba(255, 249, 232, 0.46);
  color: #a8790e;
}

.item-attr-tag.is-unofficial {
  background: rgba(245, 243, 255, 0.46);
  color: #6657f0;
}

.item-select {
  position: absolute;
  top: 7px;
  right: 7px;
  z-index: 3;
  width: 26px;
  height: 26px;
  padding: 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border: 2px solid rgba(255, 255, 255, 0.95);
  border-radius: 999px;
  background: rgba(15, 23, 42, 0.32);
  color: #ffffff;
  font-size: 13px;
  font-weight: 900;
  line-height: 1;
  box-shadow: 0 4px 12px rgba(15, 23, 42, 0.18);
}

.item-select::after {
  content: '';
  position: absolute;
  inset: -6px;
  border-radius: 999px;
}

.item-select.is-selected {
  border-color: #ffffff;
  background: #d4af37;
}

.item-quantity {
  position: absolute;
  right: 8px;
  bottom: 8px;
  z-index: 2;
  min-width: 22px;
  height: 18px;
  padding: 0 5px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border-radius: 999px;
  background: rgba(31, 41, 55, 0.76);
  color: #ffffff;
  font-size: 10px;
  font-weight: 800;
  line-height: 1;
  backdrop-filter: blur(8px);
  -webkit-backdrop-filter: blur(8px);
}

.item-body {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
  padding: 7px 9px 9px;
}

.item-name {
  margin: 0;
  min-height: calc(2 * 1.3em);
  color: #172033;
  font-size: 13px;
  font-weight: 800;
  line-height: 1.3;
  display: -webkit-box;
  overflow: hidden;
  -webkit-line-clamp: 2;
  line-clamp: 2;
  -webkit-box-orient: vertical;
  word-break: break-word;
}

.item-meta {
  margin: 0;
  min-width: 0;
  overflow: hidden;
  color: #64748b;
  font-size: 11px;
  line-height: 1.3;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.item-footer {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  margin-top: auto;
}

.item-category {
  min-width: 0;
  max-width: 62%;
  height: 20px;
  padding: 0 6px;
  display: inline-flex;
  align-items: center;
  overflow: hidden;
  border: 1px solid transparent;
  border-radius: 6px;
  font-size: 10px;
  font-weight: 800;
  line-height: 1;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.item-status {
  flex: none;
  margin-left: auto;
  height: 20px;
  padding: 0 7px;
  display: inline-flex;
  align-items: center;
  border-radius: 999px;
  background: #f1f5f9;
  color: #475569;
  font-size: 10px;
  font-weight: 800;
  line-height: 1;
  white-space: nowrap;
}

@media (prefers-reduced-motion: reduce) {
  .location-mobile-goods-item {
    transition: none;
  }
}
</style>
