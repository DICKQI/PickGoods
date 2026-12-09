<template>
  <div class="goods-form" :class="{ 'goods-form--mobile-dock': isMobile, 'goods-form--create-wizard': useCreateWizard, 'goods-form--desktop-workbench': !isMobile }">
    <div class="goods-form-header" :class="{ 'goods-form-header--mobile': isMobile }">
      <div class="goods-form-title-block">
        <div class="goods-form-title">{{ formTitle }}</div>
        <div v-if="useCreateWizard" class="create-wizard-heading">
          <span class="create-wizard-heading__step">{{ currentWizardStep.title }}</span>
          <span class="create-wizard-heading__count">{{ wizardProgressText }}</span>
        </div>
      </div>
      <el-button v-if="!isEditMode && isMobile" class="goods-form-import-btn" plain @click="openClubImport"><el-icon><Shop /></el-icon>从社团导入</el-button>
      <div v-if="isMobile" class="goods-form-header-actions">
        <el-button text type="primary" class="header-drafts-btn" @click="goDrafts">草稿箱</el-button>
        <el-dropdown trigger="click" @command="handleMobileMoreCommand">
          <el-button text class="header-more-btn" :icon="MoreFilled" circle aria-label="更多" />
          <template #dropdown>
            <el-dropdown-menu>
              <el-dropdown-item command="cancel">取消</el-dropdown-item>
              <el-dropdown-item command="reset">重置</el-dropdown-item>
            </el-dropdown-menu>
          </template>
        </el-dropdown>
      </div>
    </div>

    <div v-if="useCreateWizard" class="create-wizard-progress" aria-label="创建进度">
      <div
        v-for="(step, index) in createWizardSteps"
        :key="step.key"
        class="create-wizard-progress__item"
        :class="{
          'is-active': index === currentWizardStepIndex,
          'is-done': index < currentWizardStepIndex,
        }"
      >
        <span class="create-wizard-progress__dot">{{ index + 1 }}</span>
        <span class="create-wizard-progress__label">{{ step.title }}</span>
      </div>
    </div>

    <el-form v-if="!isEditLoading && !editLoadError" ref="formRef" :model="formData" :rules="rules" label-width="100px" label-position="top" class="goods-el-form">
      <div class="goods-form-workbench">
        <div class="goods-form-main-column">
      <!-- 基础信息分区 -->
      <Transition name="create-wizard-section" appear>
        <section v-show="shouldShowFormSection('basic')" class="form-section form-section--basic create-wizard-section-stage" :aria-hidden="useCreateWizard && currentWizardStep.key !== 'basic'">
          <div class="form-section-header" :class="{ 'form-section-header--stacked': useCreateWizard }">
            <span class="form-section-header-bar" aria-hidden="true"></span>
            <div class="form-section-header-body">
              <h3 class="form-section-title"><span class="form-section-title-text">基础信息</span></h3>
              <p class="form-section-subtitle form-section-header-copy">IP、角色与品类，都来认识一下吧~</p>
            </div>
          </div>
          <el-row :gutter="20">
            <el-col :xs="24" :sm="12">
              <el-form-item label="谷子名称" prop="name" class="is-required">
                <el-input :model-value="formData.name" placeholder="请输入谷子名称" @update:model-value="handleNameInput" />
              </el-form-item>
            </el-col>
            <el-col v-if="showAdminOwnerSelect" :xs="24" :sm="12">
              <el-form-item label="归属用户">
                <el-select
                  v-model="adminOwnerId"
                  clearable
                  filterable
                  remote
                  :remote-method="searchAdminOwners"
                  :loading="adminOwnerLoading"
                  placeholder="留空则归属当前管理员"
                  style="width: 100%"
                >
                  <el-option
                    v-for="owner in adminOwnerOptions"
                    :key="owner.id"
                    :label="owner.username"
                    :value="owner.id"
                  />
                </el-select>
              </el-form-item>
            </el-col>
            <el-col :xs="24" :sm="12">
              <el-form-item label="IP作品" prop="ip" class="is-required">
                <el-select v-model="formData.ip" placeholder="选择IP" filterable :filter-method="handleIpFilter" @change="handleIpChange" style="width: 100%">
                  <el-option v-for="ip in filteredIpOptions" :key="ip.id" :label="ipLabel(ip)" :value="ip.id" />
                </el-select>
              </el-form-item>
            </el-col>
            <el-col :xs="24" :sm="12">
              <el-form-item label="角色" prop="characters" class="is-required">
                <el-select v-model="formData.characters" placeholder="选择角色（可多选）" filterable :filter-method="handleCharacterFilter" multiple :disabled="!formData.ip" style="width: 100%">
                  <el-option v-for="char in filteredCharacters" :key="char.id" :label="char.name" :value="char.id" />
                </el-select>
              </el-form-item>
            </el-col>
            <el-col :xs="24" :sm="12">
              <el-form-item label="品类" prop="category" class="is-required">
                <el-tree-select v-model="formData.category" :data="categoryTreeOptions" :props="{ label: 'name', value: 'id', children: 'children' }" placeholder="选择品类" style="width: 100%" clearable filterable :filter-node-method="filterCategoryNode" check-strictly />
                <div v-if="selectedCategory" class="category-chip">
                  <span class="color-dot" v-if="selectedCategory.color_tag" :style="{ backgroundColor: selectedCategory.color_tag || '#a3a3a3' }"></span>
                  <span class="chip-text">{{ selectedCategory.path_name || selectedCategory.name }}</span>
                </div>
                <div v-if="classifying" class="classify-status classify-status--loading">
                  <el-icon class="is-loading"><Loading /></el-icon>
                  <span>正在识别图片形状...</span>
                </div>
                <div v-else-if="classifyResult?.shape_type === 'unknown'" class="classify-status">
                  {{ classifyResult.detail || '图片形状暂时无法可靠判断，请手动选择品类' }}
                </div>
                <div v-else-if="!selectedCategory && classifyResult?.suggestions?.length && classifyResult.shape_type" class="classify-suggestions">
                  <span class="classify-suggestions__label">{{ formatClassifyShape(classifyResult.shape_type) }}，疑似品类：</span>
                  <el-tag
                    v-for="sug in classifyResult.suggestions"
                    :key="sug.id"
                    class="classify-suggestion-tag"
                    :type="classifyResult.confidence >= 0.7 ? 'primary' : 'info'"
                    effect="plain"
                    @click="selectSuggestedCategory(sug.id)"
                  >
                    {{ sug.path_name || sug.name }}
                  </el-tag>
                  <span class="classify-confidence">{{ Math.round(classifyResult.confidence * 100) }}%</span>
                  <el-button text size="small" class="classify-dismiss-btn" @click="dismissSuggestions">
                    忽略
                  </el-button>
                </div>
              </el-form-item>
            </el-col>
            <el-col :xs="24" :sm="12">
              <el-form-item label="主题">
                <el-select v-model="formData.theme" placeholder="选择或创建主题" filterable :filter-method="handleThemeFilter" allow-create :reserve-keyword="true" @change="handleThemeSelectionChange" @create="handleThemeCreate" style="width: 100%" clearable>
                  <el-option v-for="theme in filteredThemeOptions" :key="theme.id" :label="theme.name" :value="theme.id" />
                </el-select>
              </el-form-item>
            </el-col>
            <el-col :xs="24" :sm="12">
              <el-form-item label="状态" prop="status" class="is-required">
                <el-radio-group v-model="formData.status" class="status-segmented">
                  <el-radio-button value="draft">草稿</el-radio-button>
                  <el-radio-button value="intended">意向入手</el-radio-button>
                  <el-radio-button value="in_cabinet">在馆</el-radio-button>
                  <el-radio-button value="outdoor">出街中</el-radio-button>
                  <el-radio-button value="sold">已售出</el-radio-button>
                </el-radio-group>
              </el-form-item>
            </el-col>
            <el-col :xs="24" :sm="12">
              <el-form-item label="位置" prop="location">
                <el-tree-select
                  v-model="formData.location"
                  :data="locationTreeData"
                  placeholder="选择位置"
                  clearable
                  filterable
                  style="width: 100%"
                  :props="{ label: 'label', value: 'id', children: 'children' }"
                  :filter-node-method="filterLocationNode"
                  check-strictly
                />
                <div v-if="recentLocationNodes.length || favoriteLocationNodes.length" class="location-shortcuts">
                  <button
                    v-for="node in recentLocationNodes"
                    :key="`recent-location-${node.id}`"
                    class="location-shortcut"
                    type="button"
                    @click="selectLocationShortcut(node.id)"
                  >
                    最近 {{ node.code || node.name }}
                  </button>
                  <button
                    v-for="node in favoriteLocationNodes"
                    :key="`favorite-location-${node.id}`"
                    class="location-shortcut location-shortcut--favorite"
                    type="button"
                    @click="selectLocationShortcut(node.id)"
                  >
                    常用 {{ node.code || node.name }}
                  </button>
                </div>
                <div v-else class="location-helper">位置还没想好也没关系~ 先空着，之后再慢慢整理就好啦 (つω`｡)</div>
              </el-form-item>
            </el-col>
          </el-row>
        </section>
      </Transition>

      <!-- 数量与购入信息分区 -->
      <Transition name="create-wizard-section" appear>
        <section v-show="shouldShowFormSection('meta')" class="form-section form-section--meta create-wizard-section-stage" :aria-hidden="useCreateWizard && currentWizardStep.key !== 'meta'">
          <div class="form-section-header" :class="{ 'form-section-header--stacked': useCreateWizard }">
            <span class="form-section-header-bar" aria-hidden="true"></span>
            <div class="form-section-header-body">
              <h3 class="form-section-title"><span class="form-section-title-text">数量与购入</span></h3>
              <p class="form-section-subtitle form-section-header-copy">数量、价格和入手时间，都帮你的收藏记下来啦~</p>
            </div>
          </div>
          <el-row :gutter="20" class="meta-field-grid">
            <el-col :xs="12" :sm="12">
              <el-form-item label="数量" prop="quantity" class="is-required">
                <div class="field-with-icon"><span class="field-icon">📦</span><el-input-number v-model="formData.quantity" :min="1" style="width: 100%" /></div>
              </el-form-item>
            </el-col>
            <el-col :xs="12" :sm="12">
              <el-form-item label="购入价格">
                <div class="field-with-icon"><span class="field-icon">￥</span><el-input-number v-model="formData.price" :precision="2" :min="0" placeholder="请输入价格" style="width: 100%" /></div>
              </el-form-item>
            </el-col>
            <el-col :xs="12" :sm="12">
              <el-form-item label="入手日期">
                <div class="field-with-icon"><span class="field-icon">📅</span><el-date-picker v-model="formData.purchase_date" type="date" placeholder="选择日期" style="width: 100%" value-format="YYYY-MM-DD" /></div>
              </el-form-item>
            </el-col>
            <el-col :xs="12" :sm="12">
              <el-form-item label="是否官谷">
                <el-switch v-model="formData.is_official" active-text="是" inactive-text="否" inline-prompt @change="markIsOfficialTouched" />
              </el-form-item>
            </el-col>
          </el-row>
        </section>
      </Transition>

      <!-- 备注分区 -->
      <Transition name="create-wizard-section" appear>
        <section v-show="shouldShowFormSection('notes')" class="form-section form-section--notes create-wizard-section-stage" :aria-hidden="useCreateWizard && currentWizardStep.key !== 'notes'">
          <div class="form-section-header" :class="{ 'form-section-header--stacked': useCreateWizard }">
            <span class="form-section-header-bar" aria-hidden="true"></span>
            <div class="form-section-header-body">
              <h3 class="form-section-title"><span class="form-section-title-text">备注</span></h3>
              <p class="form-section-subtitle form-section-header-copy">店铺、工艺、画师这些小细节，也一起收进档案吧~</p>
            </div>
          </div>
          <el-row :gutter="20" class="shop-field-row">
            <el-col :xs="24" :sm="8">
              <el-form-item label="店铺类型" prop="shop_platform">
                <el-select v-model="formData.shop_platform" placeholder="选择店铺类型" clearable :value-on-clear="''" style="width: 100%">
                  <el-option v-for="platform in SHOP_PLATFORMS" :key="platform.value" :label="platform.label" :value="platform.value">
                    <span class="shop-platform-option">
                      <img :src="platform.logo" :alt="`${platform.label} logo`" class="shop-platform-option__logo" />
                      {{ platform.label }}
                    </span>
                  </el-option>
                </el-select>
              </el-form-item>
            </el-col>
            <el-col :xs="24" :sm="8">
              <el-form-item label="店铺名称" prop="shop_name">
                <el-input v-model="formData.shop_name" maxlength="200" placeholder="填写店铺名称" />
              </el-form-item>
            </el-col>
            <el-col :xs="24" :sm="8">
              <el-form-item label="店铺链接" prop="shop_url">
                <el-input
                  v-model="formData.shop_url"
                  clearable
                  :maxlength="SHOP_URL_MAX_LENGTH"
                  show-word-limit
                  :placeholder="shopUrlPlaceholder"
                />
              </el-form-item>
            </el-col>
          </el-row>
          <el-row :gutter="20">
            <el-col :xs="24">
              <el-form-item label="谷子工艺" class="shop-craft-item">
                <el-select
                  v-model="selectedGoodsCraftId"
                  :loading="goodsCraftLoading"
                  placeholder="在这里选择工艺可以快速填入哦~"
                  clearable
                  filterable
                  style="width: 100%"
                  @change="handleGoodsCraftChange"
                >
                  <el-option
                    v-for="craft in goodsCraftOptions"
                    :key="craft.id"
                    :label="craft.name"
                    :value="craft.id"
                  />
                </el-select>
              </el-form-item>
              <el-form-item label="备注">
                <el-input v-model="formData.notes" type="textarea" :rows="4" placeholder="请输入备注信息" />
              </el-form-item>
            </el-col>
          </el-row>
        </section>
      </Transition>
        </div>

        <aside class="goods-form-side-column" aria-label="图片与订单识别">
      <!-- 图片分区 -->
      <Transition name="create-wizard-section" appear>
        <section v-show="shouldShowFormSection('images')" class="form-section form-section--images create-wizard-section-stage" :aria-hidden="useCreateWizard && currentWizardStep.key !== 'images'">
        <div class="form-section-header" :class="{ 'form-section-header--stacked': useCreateWizard }">
          <span class="form-section-header-bar" aria-hidden="true"></span>
          <div class="form-section-header-body">
            <h3 class="form-section-title"><span class="form-section-title-text">图片</span></h3>
          </div>
        </div>
        <div class="goods-form-media-stack">
          <div class="goods-form-main-photo-pane">
            <el-form-item label="主图">
              <div class="main-photo-card-shell">
                <el-upload v-model:file-list="mainPhotoList" list-type="picture-card" :auto-upload="false" :limit="1" :on-change="handleMainPhotoChange" :on-remove="handleMainPhotoRemove" :on-preview="handlePictureCardPreview" :http-request="dummyUpload" :show-file-list="true" class="main-photo-uploader" :class="{ 'hide-upload-trigger': mainPhotoList.length >= 1 }" :open-file-dialog-on-click="!isMobileUploadActionSheet" accept="image/*">
                  <template #trigger>
                    <span v-if="mainPhotoList.length < 1 && isMobileUploadActionSheet" class="main-photo-trigger" @click.stop.prevent="chooseMainPhotoSource"><el-icon><Plus /></el-icon></span>
                    <el-icon v-else-if="mainPhotoList.length < 1"><Plus /></el-icon>
                  </template>
                </el-upload>
              </div>
              <div v-if="formData.main_photo || mainPhotoList.length" class="main-photo-actions">
                <el-button size="small" :icon="Edit" @click="handleReEditMainPhoto">重新编辑主图</el-button>
              </div>
              <input v-if="isH5Mobile" ref="cameraInputRef" type="file" accept="image/*" capture="environment" style="display: none" @change="handleH5MainPhotoPicked" />
              <input v-if="isH5Mobile" ref="albumInputRef" type="file" accept="image/*" style="display: none" @change="handleH5MainPhotoPicked" />
            </el-form-item>
          </div>

          <div class="goods-form-additional-photos-pane">
            <el-form-item label="附件图片">
              <div class="additional-photos-section">
                <div
                  ref="additionalPhotosGridRef"
                  class="additional-photos-grid"
                  :class="{
                    'additional-photos-grid--sortable': !isMobile && additionalPhotoItems.length > 1,
                    'additional-photos-grid--sorting': isPhotoSorting,
                  }"
                  @click.capture="handleAdditionalPhotoGridClick"
                >
                  <div
                    v-for="(photo, index) in additionalPhotoItems"
                    :key="photo.key"
                    class="photo-item"
                  >
                    <el-image
                      :src="photo.kind === 'local' ? photo.preview : photo.image"
                      fit="cover"
                      class="photo-preview"
                      :preview-src-list="additionalPhotoPreviewSources"
                      :initial-index="index"
                    >
                      <template #error><div class="image-error"><el-icon><Picture /></el-icon></div></template>
                    </el-image>
                    <div class="photo-actions">
                      <el-input
                        v-model="photo.label"
                        placeholder="图片标签（可选）"
                        size="small"
                        class="photo-label-input"
                        @blur="handleExistingPhotoLabelChange(photo)"
                      />
                      <el-button
                        type="danger"
                        size="small"
                        :icon="Delete"
                        circle
                        @click="handleRemoveAdditionalPhoto(photo)"
                      />
                    </div>
                  </div>
                </div>
                <el-upload ref="additionalUploadRef" v-model:file-list="additionalPhotoList" list-type="picture-card" :auto-upload="false" :on-change="handleAdditionalPhotoChange" :on-remove="handleAdditionalPhotoRemove" :http-request="dummyUpload" :show-file-list="false" accept="image/*" multiple class="additional-photo-upload">
                  <template #trigger><el-icon><Plus /></el-icon></template>
                </el-upload>
              </div>
            </el-form-item>
          </div>
        </div>

        <!-- OCR 订单截图识别 -->
        <el-row :gutter="20" style="margin-top: 16px">
          <el-col :xs="24">
            <el-form-item label="📸 订单截图识别">
              <div class="ocr-upload-area">
                <el-upload
                  ref="ocrUploadRef"
                  :auto-upload="false"
                  :limit="1"
                  :show-file-list="false"
                  :http-request="dummyUpload"
                  :on-change="handleOcrFileChange"
                  accept="image/*"
                  class="ocr-uploader"
                >
                  <template #trigger>
                    <div class="ocr-upload-trigger" :class="{ 'is-loading': ocrUploading }">
                      <el-icon v-if="!ocrUploading" :size="20"><Picture /></el-icon>
                      <el-icon v-else :size="20" class="is-loading"><Loading /></el-icon>
                      <span>{{ ocrUploading ? '识别中...' : '上传淘宝订单截图，自动识别填充' }}</span>
                    </div>
                  </template>
                </el-upload>
                <div class="ocr-threshold-row">
                  <span class="ocr-threshold-label">匹配精度</span>
                  <el-select v-model="confidenceThreshold" size="small" style="width: 120px" :disabled="ocrUploading">
                    <el-option
                      v-for="item in confidencePresets"
                      :key="item.value"
                      :label="item.label"
                      :value="item.value"
                    />
                  </el-select>
                </div>
                <p class="ocr-upload-hint">淘宝 / 天猫订单截图也能认出来哦~ 商品名、价格和日期都交给我吧</p>
              </div>
            </el-form-item>
          </el-col>
        </el-row>
        <div v-if="!isMobile" class="desktop-action-footer" aria-label="桌面端表单操作">
          <div class="desktop-action-footer__minor">
            <el-button :icon="Close" class="sticky-btn sticky-btn--secondary desktop-action-btn desktop-action-btn--minor" @click="handleCancel">取消</el-button>
            <el-button :icon="Refresh" class="sticky-btn sticky-btn--secondary desktop-action-btn desktop-action-btn--minor" @click="handleReset">重置</el-button>
            <el-button :icon="FolderOpened" class="sticky-btn sticky-btn--secondary desktop-action-btn desktop-action-btn--minor" @click="goDrafts">草稿箱</el-button>
            <el-button v-if="!isEditMode" :icon="Shop" class="sticky-btn sticky-btn--secondary desktop-action-btn desktop-action-btn--minor" @click="openClubImport">从社团导入</el-button>
          </div>
          <div class="desktop-action-footer__primary">
            <el-button :icon="DocumentChecked" class="sticky-btn sticky-btn--secondary desktop-action-btn desktop-action-btn--draft" @click="submitByMode('draft')" :loading="submitting">保存草稿</el-button>
            <el-button :icon="Promotion" type="primary" class="sticky-btn sticky-btn--primary desktop-action-btn desktop-action-btn--publish" @click="submitByMode('publish')" :loading="submitting">{{ isEditMode ? '保存修改' : '发布' }}</el-button>
          </div>
        </div>
        </section>
      </Transition>
        </aside>
      </div>
    </el-form>

    <div v-else-if="isEditLoading" class="goods-form-loading-shell" aria-live="polite">
      <el-skeleton :rows="10" animated />
    </div>

    <div v-else class="goods-form-loading-shell goods-form-load-error">
      <el-alert :title="editLoadError || '加载谷子详情失败'" type="error" :closable="false" show-icon />
      <el-button type="primary" @click="retryEditDetail">重新加载</el-button>
      <el-button @click="router.back()">返回</el-button>
    </div>

    <!-- 移动端：底部渐变遮罩 + 双按钮 -->
    <div v-if="isMobile && !isEditLoading && !editLoadError" class="mobile-form-dock-wrap" :class="{ 'mobile-form-dock-wrap--visible': useCreateWizard || mobileFormDockVisible, 'mobile-form-dock-wrap--wizard': useCreateWizard }" aria-label="表单主操作">
      <div class="mobile-form-dock-stack">
        <div class="mobile-form-dock-fade" aria-hidden="true" />
        <div class="mobile-form-dock-actions">
          <template v-if="useCreateWizard">
            <el-button v-if="!isFirstWizardStep" class="mobile-form-dock-btn mobile-form-dock-btn--back" @click="goPreviousWizardStep">上一步</el-button>
            <el-button v-if="isLastWizardStep" class="mobile-form-dock-btn mobile-form-dock-btn--draft" @click="submitByMode('draft')" :loading="submitting">保存草稿</el-button>
            <el-button type="primary" class="mobile-form-dock-btn mobile-form-dock-btn--publish mobile-form-dock-btn--subtle" @click="handleWizardPrimaryAction" :loading="submitting">{{ isLastWizardStep ? '发布' : '下一步' }}</el-button>
          </template>
          <template v-else>
            <el-button class="mobile-form-dock-btn mobile-form-dock-btn--draft" @click="submitByMode('draft')" :loading="submitting">保存草稿</el-button>
            <el-button type="primary" class="mobile-form-dock-btn mobile-form-dock-btn--publish" @click="submitByMode('publish')" :loading="submitting">{{ isEditMode ? '保存修改' : '发布' }}</el-button>
          </template>
        </div>
      </div>
    </div>

    <!-- 移动端主图选择抽屉 -->
    <el-drawer v-model="photoSourceDrawerVisible" direction="btt" :with-header="false" size="auto" class="photo-source-drawer" :lock-scroll="!isMobile">
      <div class="action-sheet-content">
        <div class="sheet-header">选择主图</div>
        <div class="sheet-menu">
          <div class="sheet-item" @click="handlePhotoFromCamera"><el-icon><CameraIcon /></el-icon> 拍照</div>
          <div class="sheet-item" @click="handlePhotoFromAlbum"><el-icon><Picture /></el-icon> 相册选择</div>
        </div>
        <div class="sheet-cancel" @click="photoSourceDrawerVisible = false">取消</div>
      </div>
    </el-drawer>

    <el-dialog
      v-model="leaveConfirmVisible"
      width="min(90vw, 360px)"
      :class="['goods-leave-dialog', { 'is-goods-leave-mobile': isMobile }]"
      :align-center="!isMobile"
      :show-close="false"
      :lock-scroll="!isMobile"
      :close-on-click-modal="false"
      aria-label="离开编辑？"
    >
      <div class="goods-leave-content">
        <button
          v-if="!isMobile"
          type="button"
          class="goods-leave-close"
          aria-label="关闭离开编辑确认框"
          @click="stayOnGoodsForm"
        >
          <el-icon><Close /></el-icon>
        </button>
        <div class="goods-leave-icon" aria-hidden="true">
          <el-icon><Close /></el-icon>
        </div>
        <div class="goods-leave-copy">
          <h3>离开编辑？</h3>
          <p class="goods-leave-subtitle">现在填写的谷子信息还没有保存哦~</p>
        </div>
        <div class="goods-leave-warning">
          未保存的谷子信息不会保留。离开后，未保存的名称、分类、图片、备注等内容将不会保留。
        </div>
      </div>
      <template #footer>
        <div class="goods-leave-actions">
          <el-button class="goods-leave-stay" type="primary" @click="stayOnGoodsForm">留在页面</el-button>
          <el-button class="goods-leave-confirm" plain @click="confirmLeaveGoodsForm">离开页面</el-button>
        </div>
      </template>
    </el-dialog>

    <el-dialog
      v-model="resetConfirmVisible"
      width="min(90vw, 360px)"
      :class="['goods-reset-dialog', { 'is-goods-reset-mobile': isMobile }]"
      :align-center="!isMobile"
      :show-close="false"
      :lock-scroll="!isMobile"
      :close-on-click-modal="false"
      aria-label="重置表单？"
    >
      <div class="goods-reset-content">
        <button
          v-if="!isMobile"
          type="button"
          class="goods-reset-close"
          aria-label="关闭重置表单确认框"
          @click="cancelResetGoodsForm"
        >
          <el-icon><Close /></el-icon>
        </button>
        <div class="goods-reset-icon" aria-hidden="true">
          <el-icon><Refresh /></el-icon>
        </div>
        <div class="goods-reset-copy">
          <h3>重置表单？</h3>
          <p class="goods-reset-subtitle">现在填写的内容会恢复到刚进入页面时的状态哦~</p>
        </div>
        <div class="goods-reset-warning">
          重置后，未保存的修改会丢失；新增谷子会回到第一步，已填写的名称、分类、图片、备注等内容会被清空或恢复。
        </div>
      </div>
      <template #footer>
        <div class="goods-reset-actions">
          <el-button class="goods-reset-cancel" type="primary" @click="cancelResetGoodsForm">继续编辑</el-button>
          <el-button class="goods-reset-confirm" plain @click="confirmResetGoodsForm">重置表单</el-button>
        </div>
      </template>
    </el-dialog>

    <!-- 图片裁切组件 -->
    <ImageCropper
      v-if="cropDialogVisible && cropImageFile"
      :key="cropImageSrc"
      :visible="cropDialogVisible"
      :image-file="cropImageFile"
      :image-url="cropImageSrc"
      @confirm="handleCropDialogConfirm"
      @cancel="handleCropDialogCancel"
      @update:visible="onCropDialogVisibleChange"
    />

    <!-- 新建去重弹窗 -->
    <el-dialog v-model="duplicateDialogVisible" width="min(92vw, 644px)" class="duplicate-dialog" :lock-scroll="!isMobile" :close-on-click-modal="false" @close="setDuplicateSelectedId(null)">
      <template #header><span class="duplicate-dialog-title">检测到库存中已存在相同项目</span></template>
      <p class="duplicate-dialog-desc">发现几条可能重复的谷子哦~ 可以合并到已有条目，也可以坚持新建一条</p>
      <div class="duplicate-candidates-list">
        <div v-for="c in duplicateCandidates" :key="c.id" class="duplicate-candidate-card" :class="{ 'is-selected': duplicateSelectedId === c.id }" @click="setDuplicateSelectedId(c.id)">
          <div class="duplicate-candidate-thumb">
            <SquarePaddedImage v-if="c.main_photo_url" :src="c.main_photo_url" :alt="c.name" class="candidate-thumb-img" />
            <span v-else class="candidate-thumb-placeholder">无图</span>
          </div>
          <div class="duplicate-candidate-main">
            <span class="candidate-name">{{ c.name }}</span>
            <span class="candidate-meta">当前库存 {{ c.quantity }}</span>
          </div>
          <div class="duplicate-candidate-time">{{ formatCandidateCreatedAt(c.created_at) }}</div>
        </div>
      </div>
      <template #footer>
        <div class="duplicate-dialog-footer">
          <el-button @click="duplicateDialogVisible = false">取消</el-button>
          <el-button @click="handleDuplicateNew" :loading="submitting">独立新建</el-button>
          <el-button class="duplicate-merge-btn" :disabled="!duplicateSelectedId" :loading="submitting" @click="handleDuplicateMerge">合并到此条(数量+N)</el-button>
        </div>
      </template>
    </el-dialog>

    <el-dialog v-model="themeImagePickerVisible" width="min(92vw, 720px)" class="theme-image-dialog" title="选择主题图片" :lock-scroll="!isMobile" :close-on-click-modal="false">
      <div class="theme-image-grid">
        <label
          v-for="image in activeThemeImages"
          :key="image.id"
          class="theme-image-card"
          :class="{ 'is-selected': selectedThemeImageIds.includes(image.id) }"
        >
          <input v-model="selectedThemeImageIds" type="checkbox" :value="image.id" class="theme-image-card__checkbox" />
          <span class="theme-image-card__checkmark" aria-hidden="true"></span>
          <span class="theme-image-card__media">
            <img :src="image.image" :alt="image.label || '主题图片'" class="theme-image-card__img" loading="lazy" />
          </span>
          <span class="theme-image-card__label">{{ image.label || '主题图片' }}</span>
        </label>
      </div>
      <template #footer>
        <div class="theme-image-dialog-footer">
          <el-button @click="themeImagePickerVisible = false">取消</el-button>
          <el-button type="primary" :disabled="selectedThemeImageIds.length === 0" @click="applySelectedThemeImages">加入附件图片</el-button>
        </div>
      </template>
    </el-dialog>

    <OcrBatchImportDialog
      v-if="!isEditMode"
      v-model="ocrBatchDialogVisible"
      :ocr-result="ocrResult"
      :ip-options="ipOptions"
      :all-characters="characters"
      :category-options="categoryOptions"
      :defaults="ocrBatchDefaults"
      @imported="handleOcrBatchImported"
    />

    <!-- 编辑模式保留单条填充，避免误创建多条新记录 -->
    <OcrFillDialog
      v-if="isEditMode"
      v-model="ocrFillDialogVisible"
      :ocr-result="ocrResult"
      :ip-options="ipOptions"
      :all-characters="characters"
      :category-options="categoryOptions"
      :loading="ocrUploading"
      @confirm="handleOcrFillConfirm"
    />

    <!-- 图片预览 -->
    <el-image-viewer v-if="previewVisible" :url-list="[previewImage]" @close="previewVisible = false" />

    <ClubImportDialog
      v-if="!isMobile"
      v-model="clubImportVisible"
      @update:model-value="handleClubImportVisibility"
      @process="handleClubImportProcess"
      @edit="handleClubImportEdit"
    />

    <el-dialog v-else v-model="clubImportVisible" title="从社团导入谷子" width="min(92vw, 520px)" :close-on-click-modal="false">
      <el-form label-position="top">
        <el-form-item label="社团"><el-select v-model="clubImportClubId" filterable remote reserve-keyword placeholder="搜索并选择社团" style="width: 100%" :remote-method="searchClubImportClubs" :loading="clubImportClubLoading" @change="loadClubImportGoods"><el-option v-for="club in clubImportClubs" :key="club.id" :label="club.name" :value="club.id" /></el-select></el-form-item>
        <el-form-item label="谷子"><el-select v-model="clubImportGoodsId" filterable remote reserve-keyword placeholder="搜索社团谷子" style="width: 100%" :disabled="!clubImportClubId" :remote-method="searchClubImportGoods" :loading="clubImportGoodsLoading"><el-option v-for="item in clubImportGoods" :key="item.id" :label="item.name" :value="item.id" /></el-select></el-form-item>
        <el-form-item label="加入后的状态"><el-radio-group v-model="clubImportStatus"><el-radio-button value="intended">意向入手</el-radio-button><el-radio-button value="in_cabinet">在馆</el-radio-button><el-radio-button value="outdoor">出街中</el-radio-button><el-radio-button value="sold">已售出</el-radio-button></el-radio-group></el-form-item>
      </el-form>
      <template #footer><el-button @click="clubImportVisible = false">取消</el-button><el-button type="primary" :loading="clubImporting" :disabled="!clubImportGoodsId" @click="submitClubImport">导入并编辑</el-button></template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, nextTick, onMounted, onUnmounted, watch } from 'vue'
import { useRouter, useRoute } from 'vue-router'
import { ElMessage, ElMessageBox, type FormInstance, type FormRules, type UploadFile } from 'element-plus'
import Sortable from 'sortablejs'
import {
  Plus,
  Delete,
  Picture,
  Camera as CameraIcon,
  Edit,
  MoreFilled,
  Shop,
  Loading,
  Close,
  Refresh,
  FolderOpened,
  DocumentChecked,
  Promotion,
} from '@element-plus/icons-vue'
import { Camera, CameraResultType, CameraSource } from '@capacitor/camera'
import { Capacitor } from '@capacitor/core'
import { useLocationStore } from '@/stores/location'
import { createGoods, updateGoods, uploadMainPhoto, recognizeOrderImage } from '@/api/goods'
import { getAdminUsers } from '@/api/admin'
import { copyThemeImagesFromGoods, getGoodsCraftList, getThemeTemplate, patchTheme, saveThemeTemplate } from '@/api/metadata'
import type { AdminUser, GoodsCraft, GoodsCreateResponse, GoodsDetail, GoodsInput, GoodsStatus, OcrResult, ShopPlatform, ThemeImage, ThemeTemplatePayload } from '@/api/types'

import ImageCropper from '@/views/goods-form/components/ImageCropper.vue'
import OcrBatchImportDialog from '@/views/goods-form/components/OcrBatchImportDialog.vue'
import OcrFillDialog from '@/views/goods-form/components/OcrFillDialog.vue'
import ClubImportDialog from '@/views/goods-form/components/ClubImportDialog.vue'
import SquarePaddedImage from '@/components/SquarePaddedImage.vue'
import { useGoodsFormMetadata } from '@/views/goods-form/composables/useGoodsFormMetadata'
import {
  useAdditionalPhotos,
  type AdditionalPhotoItem,
  type ExistingPhoto,
} from '@/views/goods-form/composables/useAdditionalPhotos'
import { useDuplicateHandler } from '@/views/goods-form/composables/useDuplicateHandler'
import { useImageClassifier } from '@/views/goods-form/composables/useImageClassifier'
import { applyCraftToNotes } from '@/views/goods-form/craftNotes'
import { useResponsiveDevice } from '@/composables/useResponsiveDevice'
import { useGoodsEditNavigation } from '@/composables/useGoodsEditNavigation'
import { useGoodsDetailStore } from '@/stores/goodsDetail'
import { getCurrentBaseURL } from '@/utils/request'
import { ipLabel } from '@/utils/ip'
import {
  SHOP_PLATFORMS,
  SHOP_URL_MAX_LENGTH,
  isValidShopUrl,
  normalizeShopUrl,
  validateShopConsistency,
} from '@/utils/shopPlatforms'
import { readApiErrorMessage } from '@/utils/apiError'
import { getClubs, getClubGoods, getClubGoodsImportTemplate, importClubGoods } from '@/api/clubs'
import type { Club, ClubGoodsListItem, ClubImportTemplate } from '@/api/types'
import { useClubImportQueueStore, type ClubImportQueueItem } from '@/stores/clubImportQueue'
import type { TreeNode } from '@/utils/tree'
const router = useRouter()
const route = useRoute()
const locationStore = useLocationStore()
const clubImportQueue = useClubImportQueueStore()
const goodsDetailStore = useGoodsDetailStore()
const { openGoodsEdit } = useGoodsEditNavigation()
const { isMobile } = useResponsiveDevice()

const formRef = ref<FormInstance>()
const submitting = ref(false)
const isEditLoading = ref(false)
const editLoadError = ref<string | null>(null)
const leaveConfirmVisible = ref(false)
const resetConfirmVisible = ref(false)
const isEditMode = computed(() => Boolean(route.params.id))
const isAdminGoodsRoute = computed(() =>
  String(route.path || '').startsWith('/admin/goods/'),
)
const showAdminOwnerSelect = computed(
  () => isAdminGoodsRoute.value && !isEditMode.value,
)
const formTitle = computed(() => (route.params.id ? '编辑谷子' : '新增谷子'))
const sourceClubGoodsId = ref<string | null>(null)
const adminOwnerId = ref<number | null>(null)
const adminOwnerOptions = ref<AdminUser[]>([])
const adminOwnerLoading = ref(false)

type CreateWizardStepKey = 'basic' | 'meta' | 'images' | 'notes'

interface CreateWizardStep {
  key: CreateWizardStepKey
  title: string
  validationFields: string[]
}

const createWizardSteps: CreateWizardStep[] = [
  { key: 'basic', title: '基础信息', validationFields: ['name', 'ip', 'characters', 'category', 'status'] },
  { key: 'meta', title: '数量与购入', validationFields: ['quantity'] },
  { key: 'images', title: '图片与识别', validationFields: [] },
  { key: 'notes', title: '备注与发布', validationFields: [] },
]

const currentWizardStepIndex = ref(0)
const useCreateWizard = computed(() => isMobile.value && !isEditMode.value)
const currentWizardStep = computed<CreateWizardStep>(() => createWizardSteps[currentWizardStepIndex.value] ?? createWizardSteps[0]!)
const wizardProgressText = computed(() => `${currentWizardStepIndex.value + 1}/${createWizardSteps.length}`)
const isFirstWizardStep = computed(() => currentWizardStepIndex.value === 0)
const isLastWizardStep = computed(() => currentWizardStepIndex.value === createWizardSteps.length - 1)
const shouldShowFormSection = (section: CreateWizardStepKey) => !useCreateWizard.value || currentWizardStep.value.key === section

const formData = ref({
  name: '',
  ip: undefined as number | undefined,
  characters: [] as number[],
  category: undefined as number | undefined,
  theme: undefined as number | string | undefined | null,
  status: 'in_cabinet' as GoodsStatus,
  location: undefined as number | undefined,
  quantity: 1,
  price: undefined as number | undefined,
  purchase_date: '',
  is_official: false,
  shop_platform: '' as ShopPlatform | '',
  shop_name: '',
  shop_url: '',
  notes: '',
  main_photo: '',
})

const shopUrlPlaceholder = computed(() => {
  const platform = SHOP_PLATFORMS.find(item => item.value === formData.value.shop_platform)
  return platform ? `https://${platform.hosts[0]}/...` : '填写店铺链接（可选）'
})

const clubImportVisible = ref(false)
const clubImporting = ref(false)
const clubImportClubs = ref<Club[]>([])
const clubImportClubLoading = ref(false)
const clubImportClubId = ref<number | null>(null)
const clubImportGoods = ref<ClubGoodsListItem[]>([])
const clubImportGoodsLoading = ref(false)
const clubImportGoodsId = ref<string | null>(null)
const clubImportStatus = ref<'intended' | 'in_cabinet' | 'outdoor' | 'sold'>('intended')

function queryValue(value: unknown) {
  if (Array.isArray(value)) return value[0] ? String(value[0]) : null
  return value ? String(value) : null
}

function currentClubImportQueueId() {
  return queryValue(route.query.club_import_queue)
}

const handleClubImportVisibility = (visible: boolean) => {
  clubImportVisible.value = visible
  if (!visible && currentClubImportQueueId() && clubImportQueue.isComplete) {
    clubImportQueue.clear()
    void router.replace({ name: 'GoodsNew' })
  }
}

const handleClubImportProcess = async (queueId: string, item: ClubImportQueueItem) => {
  clubImportVisible.value = false
  clubImportQueue.markProcessing(item.goodsId)
  await router.push({
    name: 'GoodsNew',
    query: {
      club_import_queue: queueId,
      club_id: String(item.clubId),
      club_goods_id: item.goodsId,
    },
  })
}

const handleClubImportEdit = async (goodsId: string) => {
  clubImportVisible.value = false
  await openGoodsEdit(goodsId, isAdminGoodsRoute.value ? 'AdminGoodsEdit' : 'GoodsEdit')
}

const openClubImport = async () => {
  clubImportVisible.value = true
  if (clubImportClubs.value.length > 0) return
  await searchClubImportClubs('')
}

const searchAdminOwners = async (keyword: string) => {
  if (!showAdminOwnerSelect.value) return
  adminOwnerLoading.value = true
  try {
    adminOwnerOptions.value = (
      await getAdminUsers({
        account_type: 'collector',
        search: keyword.trim() || undefined,
        page_size: 50,
      })
    ).results
  } finally {
    adminOwnerLoading.value = false
  }
}

const leaveAfterGoodsSave = () => {
  void router.push(
    isAdminGoodsRoute.value ? { name: 'AdminGoods' } : { name: 'CloudShowcase' },
  )
}

const searchClubImportClubs = async (keyword: string) => {
  clubImportClubLoading.value = true
  try {
    clubImportClubs.value = (await getClubs({ page_size: 100, search: keyword.trim() || undefined })).results
  } catch {} finally {
    clubImportClubLoading.value = false
  }
}

const fetchClubImportGoods = async (keyword = '') => {
  clubImportGoodsLoading.value = true
  try {
    if (!clubImportClubId.value) return
    clubImportGoods.value = (await getClubGoods(clubImportClubId.value, { page_size: 100, search: keyword.trim() || undefined })).results
  } catch {} finally {
    clubImportGoodsLoading.value = false
  }
}

const loadClubImportGoods = async () => {
  clubImportGoodsId.value = null
  clubImportGoods.value = []
  await fetchClubImportGoods()
}

const searchClubImportGoods = async (keyword: string) => {
  await fetchClubImportGoods(keyword)
}

const applyClubImportTemplate = (template: ClubImportTemplate) => {
  sourceClubGoodsId.value = template.source_item_id
  formData.value = {
    ...formData.value,
    name: template.defaults.name,
    ip: template.defaults.ip_id,
    characters: template.defaults.character_ids,
    category: template.defaults.category_id,
    // Theme records are user-scoped. Use the source name as a pending personal
    // theme so ensureThemeCreated() reuses/creates a collector-owned record
    // instead of submitting the club's private theme id.
    theme: template.defaults.theme_name ?? template.source.theme?.name ?? null,
    status: clubImportStatus.value || template.defaults.status,
    quantity: template.defaults.quantity,
    price: template.defaults.price ? Number(template.defaults.price) : undefined,
    purchase_date: template.defaults.purchase_date || '',
    notes: template.defaults.notes,
    is_official: template.defaults.is_official,
    shop_platform: '',
    shop_name: '',
    shop_url: '',
    main_photo: template.source.main_photo || '',
  }
  additionalPhotos.resetNewPhotos()
  mainPhotoFile.value = null
  releaseMainPhotoListUrls()
  mainPhotoList.value = template.source.main_photo
    ? [{ name: '社团来源主图', url: template.source.main_photo, status: 'success' } as UploadFile]
    : []
  setExistingPhotos(template.source.additional_photos, { kind: 'club-source' })
  if (template.existing) {
    ElMessage.info(`已有同来源库存 ${template.existing.quantity} 件，提交时可确认增加数量`)
  }
}

const loadClubImportTemplate = async (clubId: number, goodsId: string) => {
  const template = await getClubGoodsImportTemplate(clubId, goodsId)
  applyClubImportTemplate(template)
}

const submitClubImport = async () => {
  if (!clubImportGoodsId.value) return
  clubImporting.value = true
  try {
    if (!clubImportClubId.value) return
    await loadClubImportTemplate(clubImportClubId.value, clubImportGoodsId.value)
    clubImportVisible.value = false
    ElMessage.success('已填充社团条目，可继续编辑后保存')
  } catch (error: any) {
    ElMessage.error(error?.response?.data?.detail || error?.message || '导入模板加载失败')
  } finally {
    clubImporting.value = false
  }
}

const goodsCraftOptions = ref<GoodsCraft[]>([])
const selectedGoodsCraftId = ref<number | null>(null)
const goodsCraftLoading = ref(false)

const loadGoodsCrafts = async () => {
  goodsCraftLoading.value = true
  try {
    goodsCraftOptions.value = await getGoodsCraftList()
  } catch (error) {
    console.error('工艺列表加载失败:', error)
    ElMessage.warning('工艺列表加载失败')
  } finally {
    goodsCraftLoading.value = false
  }
}

const handleGoodsCraftChange = (craftId: number | null) => {
  selectedGoodsCraftId.value = craftId
  const craft = goodsCraftOptions.value.find((item) => item.id === craftId)
  if (!craft) return
  formData.value.notes = applyCraftToNotes(formData.value.notes, craft.name)
}

const recentLocationNodes = computed(() => (locationStore.recentNodes ?? []).slice(0, 4))
const favoriteLocationNodes = computed(() =>
  (locationStore.favoriteNodes ?? [])
    .filter((node) => !recentLocationNodes.value.some((recent) => recent.id === node.id))
    .slice(0, 4),
)
const fallbackLocationTree = ref<TreeNode[]>([])
const locationTreeHasId = (nodes: TreeNode[], id: number): boolean =>
  nodes.some((node) => node.id === id || (node.children ? locationTreeHasId(node.children, id) : false))
const locationTreeData = computed(() => {
  const tree = locationStore.treeData
  if (tree.length === 0) return fallbackLocationTree.value
  const missingFallbackNodes = fallbackLocationTree.value.filter(
    (node) => !locationTreeHasId(tree, node.id),
  )
  return missingFallbackNodes.length > 0 ? [...tree, ...missingFallbackNodes] : tree
})

const filterLocationNode = (keyword: string, data?: TreeNode) => {
  if (!data) return false
  const query = keyword.trim().toLowerCase()
  if (!query) return true
  const node = data.data
  return [data.label, node?.name, node?.path_name, node?.code]
    .filter(Boolean)
    .some((value) => String(value).toLowerCase().includes(query))
}

const selectLocationShortcut = (id: number) => {
  formData.value.location = id
  locationStore.markRecentLocation(id)
}

const rememberSubmittedLocation = (locationId?: number | null) => {
  if (locationId) {
    locationStore.markRecentLocation(locationId)
  }
}

const rules: FormRules = {
  name: [{ required: true, message: '请输入谷子名称', trigger: 'blur' }],
  ip: [{ required: true, message: '请选择IP', trigger: 'change' }],
  characters: [{ required: true, message: '请至少选择一个角色', trigger: 'change' }, { type: 'array', min: 1, message: '请至少选择一个角色', trigger: 'change' }],
  category: [{ required: true, message: '请选择品类', trigger: 'change' }],
  status: [{ required: true, message: '请选择状态', trigger: 'change' }],
  shop_platform: [{
    validator: (_rule, value, callback) => {
      const hasShopInfo = Boolean(formData.value.shop_name?.trim() || formData.value.shop_url?.trim())
      if (hasShopInfo && !value) callback(new Error('请选择店铺类型'))
      else callback()
    },
    trigger: 'change',
  }],
  shop_url: [{
    validator: (_rule, value, callback) => {
      if (!value || isValidShopUrl(value)) {
        callback()
        return
      }
      if (String(value).trim().length > SHOP_URL_MAX_LENGTH) {
        callback(new Error(`店铺链接不能超过 ${SHOP_URL_MAX_LENGTH} 个字符`))
        return
      }
      callback(new Error('店铺链接需是 http:// 或 https:// 开头的完整网址'))
    },
    trigger: 'blur',
  }],
}

// ── Composables ──

const goodsId = computed(() => {
  const id = route.params.id
  return Array.isArray(id) ? id[0] : id
})

const metadata = useGoodsFormMetadata(formData)
const {
  ipOptions, filteredIpOptions, characters, categoryOptions, themeOptions, filteredThemeOptions, filteredCharacters,
  categoryTreeOptions, selectedCategory,
  pendingThemeName, handleIpChange, handleIpFilter, handleCharacterFilter, handleThemeFilter, filterCategoryNode,
  handleThemeChange: applyThemeSelection, handleThemeCreate, ensureThemeCreated, loadMetadata,
  wasThemeCreatedInCurrentFlow, seedSelectionFromDetail,
} = metadata

const additionalPhotos = useAdditionalPhotos(goodsId)
const {
  additionalPhotoItems, newAdditionalPhotoFiles,
  additionalPhotoPreviewSources, additionalPhotoList,
  handleAdditionalPhotoChange, handleAdditionalPhotoRemove,
  handleRemoveAdditionalPhoto, handlePhotoLabelChange,
  moveAdditionalPhoto, handleAdditionalPhotosUpload,
  getClubSourcePhotoIdsInDisplayOrder, getClubSourcePhotoLabelOverrides,
  hydrateMergedPhotos, adoptClubSourcePhotos, persistAdditionalPhotoOrder,
  setExistingPhotos, cleanupNewPhotos, addNewPhotoFile,
} = additionalPhotos

const additionalPhotosGridRef = ref<HTMLElement | null>(null)
const isPhotoSorting = ref(false)
let additionalPhotoSortable: ReturnType<typeof Sortable.create> | null = null
let suppressAdditionalPhotoClick = false
let suppressAdditionalPhotoClickTimer: number | undefined

const destroyAdditionalPhotoSortable = () => {
  additionalPhotoSortable?.destroy()
  additionalPhotoSortable = null
  isPhotoSorting.value = false
}

const initAdditionalPhotoSortable = async () => {
  await nextTick()
  destroyAdditionalPhotoSortable()
  if (isMobile.value || !additionalPhotosGridRef.value) return

  additionalPhotoSortable = Sortable.create(additionalPhotosGridRef.value, {
    animation: 150,
    draggable: '.photo-item',
    filter: 'input, button',
    ghostClass: 'photo-item--ghost',
    chosenClass: 'photo-item--chosen',
    dragClass: 'photo-item--dragging',
    onStart: () => {
      isPhotoSorting.value = true
    },
    onEnd: (event: { oldIndex?: number; newIndex?: number }) => {
      isPhotoSorting.value = false
      suppressAdditionalPhotoClick = true
      if (suppressAdditionalPhotoClickTimer !== undefined) {
        window.clearTimeout(suppressAdditionalPhotoClickTimer)
      }
      suppressAdditionalPhotoClickTimer = window.setTimeout(() => {
        suppressAdditionalPhotoClick = false
        suppressAdditionalPhotoClickTimer = undefined
      }, 0)
      moveAdditionalPhoto(event.oldIndex ?? 0, event.newIndex ?? 0)
    },
  })
}

const handleAdditionalPhotoGridClick = (event: MouseEvent) => {
  if (!suppressAdditionalPhotoClick) return
  suppressAdditionalPhotoClick = false
  event.preventDefault()
  event.stopPropagation()
}

const handleExistingPhotoLabelChange = (photo: AdditionalPhotoItem) => {
  if (photo.kind === 'local') return
  void handlePhotoLabelChange(photo as ExistingPhoto)
}

const DEFAULT_NOTES_TEMPLATE = '工艺：\n画师：\n主题：'
const activeThemeTemplatePayload = ref<ThemeTemplatePayload | null>(null)
const themeImagePickerVisible = ref(false)
const selectedThemeImageIds = ref<number[]>([])
const appliedThemeImageIds = ref<Set<number>>(new Set())
const isOfficialTouched = ref(false)
const activeThemeImages = computed<ThemeImage[]>(() => activeThemeTemplatePayload.value?.images ?? [])

const isBlankText = (value: string | null | undefined) => !value || value.trim() === ''

const isBlankTemplateField = (value: unknown) => {
  if (Array.isArray(value)) return value.length === 0
  if (typeof value === 'string') {
    return isBlankText(value) || value.trim() === DEFAULT_NOTES_TEMPLATE.trim()
  }
  return value === undefined || value === null
}

type GoodsNameSource = 'auto' | 'user' | 'external'

const lastAutoGeneratedName = ref('')
const isSettingGoodsName = ref(false)
const hasUserEditedGoodsName = ref(false)

const setGoodsName = (name: string, source: GoodsNameSource) => {
  isSettingGoodsName.value = true
  formData.value.name = name
  if (source === 'auto') {
    lastAutoGeneratedName.value = name
    hasUserEditedGoodsName.value = false
  } else if (source === 'user') {
    hasUserEditedGoodsName.value = name.trim() !== ''
    if (!hasUserEditedGoodsName.value) lastAutoGeneratedName.value = ''
  } else {
    hasUserEditedGoodsName.value = name.trim() !== ''
    lastAutoGeneratedName.value = ''
  }
  void nextTick(() => {
    isSettingGoodsName.value = false
  })
}

const handleNameInput = (value: string) => {
  setGoodsName(value, 'user')
}

const getSelectedCharacterNameForAutoName = () => {
  if (formData.value.characters.length !== 1) return null
  const character = characters.value.find(item => item.id === formData.value.characters[0])
  return character?.name?.trim() || null
}

const getThemeNameForAutoName = () => {
  if (pendingThemeName.value) return pendingThemeName.value
  const theme = formData.value.theme
  if (typeof theme === 'string') return theme.trim() || null
  if (typeof theme === 'number') {
    return themeOptions.value.find(item => item.id === theme)?.name?.trim() || null
  }
  return null
}

const getTopLevelCategoryNameForAutoName = () => {
  let category = categoryOptions.value.find(item => item.id === formData.value.category)
  if (!category) return null

  const seen = new Set<number>()
  while (category.parent !== null && !seen.has(category.id)) {
    seen.add(category.id)
    const parent = categoryOptions.value.find(item => item.id === category!.parent)
    if (!parent) break
    category = parent
  }

  return category.name?.trim() || null
}

const buildAutoGoodsName = () => {
  const characterName = getSelectedCharacterNameForAutoName()
  const themeName = getThemeNameForAutoName()
  const categoryName = getTopLevelCategoryNameForAutoName()
  if (!characterName || !themeName || !categoryName) return null
  return `${characterName}《${themeName}》${categoryName}`
}

const refreshAutoGoodsName = () => {
  if (hasUserEditedGoodsName.value) return

  const currentName = formData.value.name.trim()
  if (currentName && currentName !== lastAutoGeneratedName.value) {
    hasUserEditedGoodsName.value = true
    return
  }

  const nextName = buildAutoGoodsName()
  if (!nextName) {
    if (currentName && currentName === lastAutoGeneratedName.value) {
      setGoodsName('', 'auto')
    }
    return
  }

  if (formData.value.name !== nextName) {
    setGoodsName(nextName, 'auto')
  }
}

watch(
  () => [
    formData.value.name,
    formData.value.characters.join(','),
    formData.value.category,
    formData.value.theme,
    pendingThemeName.value,
    characters.value,
    categoryOptions.value,
    themeOptions.value,
  ],
  () => {
    if (isSettingGoodsName.value) return
    if (formData.value.name.trim() === '') {
      hasUserEditedGoodsName.value = false
      if (lastAutoGeneratedName.value && formData.value.name !== lastAutoGeneratedName.value) {
        lastAutoGeneratedName.value = ''
      }
    }
    refreshAutoGoodsName()
  },
  { deep: true },
)

const markIsOfficialTouched = () => {
  isOfficialTouched.value = true
}

const applyThemeTemplateDefaults = (payload: ThemeTemplatePayload) => {
  const template = payload.template
  if (!template) return
  const fd = formData.value

  if (isBlankTemplateField(fd.ip) && template.ip?.id) {
    fd.ip = template.ip.id
  }
  if (!isOfficialTouched.value) {
    fd.is_official = template.is_official
  }
  if (isBlankTemplateField(fd.notes) && template.notes) {
    fd.notes = template.notes
  }
}

const askToUseThemeImages = async (images: ThemeImage[]) => {
  if (images.length === 0) return
  const freshImages = images.filter(image => !appliedThemeImageIds.value.has(image.id))
  if (freshImages.length === 0) return

  try {
    await ElMessageBox.confirm('该主题有历史图片，是否从主题图片池中选择附件图？', '使用主题图片', {
      type: 'info',
      confirmButtonText: '选择图片',
      cancelButtonText: '暂不使用',
    })
    selectedThemeImageIds.value = freshImages.map(image => image.id)
    themeImagePickerVisible.value = true
  } catch {
    // 用户取消选择历史图片，不影响主题模板字段填充。
  }
}

const loadAndApplyThemeTemplate = async (themeId: number) => {
  try {
    const payload = await getThemeTemplate(themeId)
    activeThemeTemplatePayload.value = payload
    applyThemeTemplateDefaults(payload)
    await askToUseThemeImages(payload.images)
  } catch (err: any) {
    ElMessage.warning(err?.message || '主题模板加载失败')
  }
}

const handleThemeChange = async (value: number | string | null) => {
  applyThemeSelection(value)
  if (!isEditMode.value && typeof formData.value.theme === 'number') {
    await loadAndApplyThemeTemplate(formData.value.theme)
  } else {
    activeThemeTemplatePayload.value = null
    themeImagePickerVisible.value = false
    selectedThemeImageIds.value = []
  }
}

const handleThemeSelectionChange = handleThemeChange

const buildThemeTemplatePayload = () => ({
  ip_id: formData.value.ip!,
  is_official: formData.value.is_official,
  notes: formData.value.notes || null,
})

const promptAndCreateThemeTemplate = async (goodsIdValue: string, themeId: number | null | undefined) => {
  if (!themeId || !wasThemeCreatedInCurrentFlow(themeId)) return
  if (!formData.value.ip) return

  try {
    await ElMessageBox.confirm(
      '要基于当前填写内容创建主题模板吗？下次选择该主题时会自动填充 IP、官谷和备注，不会填入名称、角色和入手日期。',
      '创建主题模板',
      {
        type: 'warning',
        confirmButtonText: '创建模板',
        cancelButtonText: '不创建模板',
        // 这一步不允许被「跳过」：关掉所有隐式关闭途径。
        // closeOnHashChange 默认是 true，路由 hash 变化会静默关掉弹窗。
        showClose: false,
        closeOnClickModal: false,
        closeOnPressEscape: false,
        closeOnHashChange: false,
      },
    )
  } catch (action) {
    // 'cancel' = 用户点了「不创建模板」；'close' = 被其它途径关闭。
    // 两者都不创建模板，但后者值得留痕，便于排查「用户说没看到弹窗」。
    if (action !== 'cancel') {
      console.warn('创建主题模板弹窗被关闭（未选择）:', action)
    }
    return
  }

  // 模板与图片复制分开 try：模板存成功但图片复制失败时，不应整体报失败。
  await saveThemeTemplate(themeId, buildThemeTemplatePayload())
  try {
    await copyThemeImagesFromGoods(themeId, goodsIdValue)
  } catch (error) {
    console.error('主题图片复制失败:', error)
    ElMessage.warning('主题模板已保存，但图片复制失败')
  }
}

const resolveThemeImageUrl = (url: string) => {
  if (/^https?:\/\//i.test(url) || url.startsWith('blob:') || url.startsWith('data:')) return url
  return new URL(url, getCurrentBaseURL()).toString()
}

const fileNameFromUrl = (url: string, index: number, mime: string) => {
  const fallbackExt = mime.includes('/') ? mime.split('/')[1] : 'jpg'
  const cleanUrl = url.split('?')[0] || ''
  const lastPart = cleanUrl.split('/').filter(Boolean).pop()
  return lastPart || `theme_image_${Date.now()}_${index}.${fallbackExt}`
}

const applySelectedThemeImages = async () => {
  try {
    const selectedIds = new Set(selectedThemeImageIds.value)
    const images = activeThemeImages.value.filter(image => selectedIds.has(image.id))
    for (const [index, image] of images.entries()) {
      if (appliedThemeImageIds.value.has(image.id)) continue
      const imageUrl = resolveThemeImageUrl(image.image)
      const response = await fetch(imageUrl)
      if (!response.ok) throw new Error(`拉取主题图片失败：${response.status}`)
      const blob = await response.blob()
      const mime = blob.type || 'image/jpeg'
      const file = new File([blob], fileNameFromUrl(image.image, index, mime), { type: mime })
      addNewPhotoFile(file, { label: image.label || '', preview: URL.createObjectURL(file) })
      appliedThemeImageIds.value = new Set([...appliedThemeImageIds.value, image.id])
    }
    themeImagePickerVisible.value = false
    selectedThemeImageIds.value = []
  } catch (error) {
    console.error('主题图片加入失败:', error)
    ElMessage.warning('主题图片加入失败')
  }
}

const imageClassifier = useImageClassifier()
const { classifying, classifyResult, dismissSuggestions, runClassification } = imageClassifier

const formatClassifyShape = (shapeType: 'round' | 'square' | 'rectangle' | 'unknown' | null) => ({
  round: '圆形',
  square: '正方形',
  rectangle: '长方形',
  unknown: '未知形状',
}[shapeType || 'unknown'])

const getThemeDescriptionFromNotes = () => {
  const notes = formData.value.notes?.trim() ?? ''
  if (!notes || notes === DEFAULT_NOTES_TEMPLATE.trim()) return null
  return notes
}

const syncNewThemeNotes = async (themeId: number | null | undefined) => {
  if (!themeId || !wasThemeCreatedInCurrentFlow(themeId)) return

  const description = getThemeDescriptionFromNotes()
  if (!description) return

  try {
    await patchTheme(themeId, { description })
  } catch (error) {
    console.error('保存主题备注失败:', error)
    ElMessage.warning('主题备注保存失败')
  }
}

const runNewThemePostSaveFlow = async (
  goodsIdValue: string,
  mode: 'draft' | 'publish',
  themeId: number | null | undefined,
) => {
  await syncNewThemeNotes(themeId)
  if (mode !== 'publish') return
  // 模板属于「谷子创建成功后的附加动作」。它失败绝不能冒泡到 submitByMode 的
  // catch：那会把已经落库的成功提示成「提交失败」，让用户以为没保存而重复提交。
  try {
    await promptAndCreateThemeTemplate(goodsIdValue, themeId ?? null)
  } catch (error) {
    console.error('创建主题模板失败:', error)
    ElMessage.warning('谷子已保存，但主题模板创建失败，可在「主题管理」里手动创建')
  }
}

const onCreateOrMergeSuccess = async (result: GoodsCreateResponse, mode: 'draft' | 'publish', themeId?: number | null) => {
  const id = result.id
  goodsDetailStore.invalidateGoodsDetail(id)
  if (mainPhotoFile.value) {
    await uploadMainPhoto(id, mainPhotoFile.value)
  }
  const clubSourcePhotoIds = sourceClubGoodsId.value
    ? getClubSourcePhotoIdsInDisplayOrder()
    : []
  if (result.merged) {
    hydrateMergedPhotos(result.additional_photos)
  } else if (sourceClubGoodsId.value) {
    adoptClubSourcePhotos(result.additional_photos, clubSourcePhotoIds)
  }
  if (newAdditionalPhotoFiles.value.length > 0) {
    await handleAdditionalPhotosUpload(id)
  }
  await persistAdditionalPhotoOrder(id)
  if (!result.merged) {
    await runNewThemePostSaveFlow(id, mode, themeId)
  }
  if (result.merged) {
    ElMessage.success('已合并到已有谷子')
  } else if (result.saved_as_draft || mode === 'draft') {
    ElMessage.success('草稿已保存')
  } else {
    ElMessage.success('创建成功')
  }
  rememberSubmittedLocation(result.location ?? formData.value.location ?? null)
  const queueId = currentClubImportQueueId()
  if (queueId && sourceClubGoodsId.value && clubImportQueue.queueId === queueId) {
    clubImportQueue.markCompleted(
      sourceClubGoodsId.value,
      result.id,
      result.merged ? '已合并到已有库存' : (mode === 'draft' ? '草稿已保存' : '已创建个人库存'),
    )
    const nextItem = clubImportQueue.nextPending()
    if (nextItem) {
      ElMessage.info(`已完成 1 项，继续处理：${nextItem.name}`)
      await router.push({
        name: 'GoodsNew',
        query: {
          club_import_queue: queueId,
          club_id: String(nextItem.clubId),
          club_goods_id: nextItem.goodsId,
        },
      })
    } else {
      resetForNewGoods()
      ElMessage.success('本次社团导入队列已完成')
      await router.push({ name: 'GoodsNew', query: { club_import_queue: queueId } })
    }
    return
  }
  leaveAfterGoodsSave()
}

const duplicateHandler = useDuplicateHandler({ onSuccess: onCreateOrMergeSuccess })
const {
  duplicateDialogVisible, duplicateCandidates, duplicateSelectedId,
  setDuplicateSelectedId, formatCandidateCreatedAt,
  openDuplicateDialog, handleDuplicateMerge, handleDuplicateNew,
} = duplicateHandler

// ── Main photo state ──

const mainPhotoFile = ref<File | null>(null)
const mainPhotoList = ref<UploadFile[]>([])
const previewVisible = ref(false)
const previewImage = ref('')

const handlePictureCardPreview = (uploadFile: UploadFile) => {
  previewImage.value = uploadFile.url!
  previewVisible.value = true
}

const dummyUpload = () => Promise.resolve()

const releaseMainPhotoListUrls = () => {
  mainPhotoList.value.forEach((file) => {
    if (file.url?.startsWith('blob:')) URL.revokeObjectURL(file.url)
  })
}

const setMainPhotoFromFile = (file: File) => {
  releaseMainPhotoListUrls()
  mainPhotoFile.value = file
  formData.value.main_photo = ''
  mainPhotoList.value = [{
    name: file.name || 'main_photo',
    url: URL.createObjectURL(file),
    status: 'success',
  } as UploadFile]
}

const handleMainPhotoRemove = () => {
  releaseMainPhotoListUrls()
  mainPhotoFile.value = null
  mainPhotoList.value = []
  formData.value.main_photo = ''
  dismissSuggestions()
}

// ── Edit detail hydration ──

const getEditableStateSnapshot = () => JSON.stringify({
  formData: formData.value,
  locationFallback: fallbackLocationTree.value.map((node) => ({
    id: node.id,
    label: node.label,
    path: node.data?.path_name,
  })),
  mainPhotoFile: mainPhotoFile.value
    ? {
        name: mainPhotoFile.value.name,
        size: mainPhotoFile.value.size,
        type: mainPhotoFile.value.type,
      }
    : null,
  mainPhotoList: mainPhotoList.value.map((file) => ({
    name: file.name,
    url: file.url,
  })),
  additionalPhotos: additionalPhotoItems.value.map((item) =>
    item.kind === 'local'
      ? {
          kind: item.kind,
          name: item.file.name,
          size: item.file.size,
          type: item.file.type,
          label: item.label,
          preview: item.preview,
        }
      : {
          kind: item.kind,
          id: item.id,
          image: item.image,
          label: item.label,
          order: item.order,
        },
  ),
})

let editLoadSequence = 0
let initialEditSnapshot = ''

const setFallbackLocation = (detail: GoodsDetail) => {
  if (!detail.location) {
    fallbackLocationTree.value = []
    return
  }

  const path = detail.location_path || ''
  const name = path.split('/').map((segment) => segment.trim()).filter(Boolean).pop() || '已选位置'
  fallbackLocationTree.value = [{
    id: detail.location,
    label: name,
    children: [],
    data: {
      id: detail.location,
      name,
      parent: null,
      path_name: path,
      order: 0,
    },
  }]
}

const applyGoodsDetail = (data: GoodsDetail) => {
  formData.value = {
    name: data.name,
    ip: data.ip.id,
    characters: data.characters.map((character) => character.id),
    category: data.category.id,
    theme: data.theme?.id || null,
    status: data.status as GoodsStatus,
    location: data.location || undefined,
    quantity: data.quantity ?? 1,
    price: data.price ? parseFloat(data.price) : undefined,
    purchase_date: data.purchase_date || '',
    is_official: data.is_official,
    shop_platform: (data.shop_platform || '') as ShopPlatform | '',
    shop_name: data.shop_name || '',
    shop_url: data.shop_url || '',
    notes: data.notes || '',
    main_photo: data.main_photo || '',
  }
  seedSelectionFromDetail(data)
  setFallbackLocation(data)
  hasUserEditedGoodsName.value = Boolean(data.name?.trim())
  lastAutoGeneratedName.value = ''
  isOfficialTouched.value = false
  mainPhotoFile.value = null
  releaseMainPhotoListUrls()
  mainPhotoList.value = data.main_photo
    ? [{ url: data.main_photo, name: 'main_photo' } as UploadFile]
    : []
  additionalPhotos.resetNewPhotos()
  setExistingPhotos(data.additional_photos ?? [])
  initialEditSnapshot = getEditableStateSnapshot()
}

const loadEditDetail = async (id: string, force = false) => {
  const sequence = ++editLoadSequence
  const cached = goodsDetailStore.getCachedGoodsDetail(id)

  if (cached) {
    applyGoodsDetail(cached)
    isEditLoading.value = false
    editLoadError.value = null
  } else {
    isEditLoading.value = true
    editLoadError.value = null
  }

  try {
    const data = await goodsDetailStore.ensureGoodsDetail(id, {
      force: force || !cached,
      silent: true,
      waitForRefresh: Boolean(cached),
    })
    if (sequence !== editLoadSequence) return

    if (!cached || getEditableStateSnapshot() === initialEditSnapshot) {
      applyGoodsDetail(data)
    }
    isEditLoading.value = false
    editLoadError.value = null
  } catch (err: any) {
    if (sequence !== editLoadSequence) return
    const status = err?.response?.status
    const isPermanentFailure = [401, 403, 404, 410].includes(status)
    if (cached && !isPermanentFailure) {
      console.warn('后台校验谷子详情失败，继续使用缓存内容:', err)
    } else {
      if (isPermanentFailure) goodsDetailStore.invalidateGoodsDetail(id)
      editLoadError.value = err?.response?.data?.detail || err?.message || '加载谷子详情失败'
    }
    isEditLoading.value = false
  }
}

const retryEditDetail = () => {
  if (goodsId.value) void loadEditDetail(goodsId.value, true)
}

if (goodsId.value) {
  const cachedDetail = goodsDetailStore.getCachedGoodsDetail(goodsId.value)
  if (cachedDetail) {
    applyGoodsDetail(cachedDetail)
  } else {
    isEditLoading.value = true
  }
}

// ── Crop dialog state ──

const cropDialogVisible = ref(false)
const cropImageSrc = ref('')
const cropImageFile = ref<File | null>(null)

const releaseCropSourceUrl = () => {
  if (cropImageSrc.value.startsWith('blob:')) {
    URL.revokeObjectURL(cropImageSrc.value)
  }
  cropImageSrc.value = ''
}

const openCropDialog = (file: File, previewUrl?: string) => {
  releaseCropSourceUrl()
  cropImageFile.value = file
  if (previewUrl) {
    cropImageSrc.value = previewUrl
  } else {
    cropImageSrc.value = URL.createObjectURL(file)
  }
  cropDialogVisible.value = true
}

const handleMainPhotoChange = (uploadFile: UploadFile) => {
  const file = uploadFile.raw
  if (file) {
    openCropDialog(file)
    mainPhotoList.value = []
  }
}

const handleCropDialogConfirm = (file: File) => {
  setMainPhotoFromFile(file)
  if (!isEditMode.value && !formData.value.category) {
    void runClassification(file)
  } else {
    dismissSuggestions()
  }
}

const selectSuggestedCategory = (categoryId: number) => {
  formData.value.category = categoryId
  dismissSuggestions()
}

const handleCropDialogCancel = () => { cropDialogVisible.value = false }

const onCropDialogVisibleChange = (v: boolean) => {
  cropDialogVisible.value = v
  if (!v) {
    cropImageFile.value = null
    releaseCropSourceUrl()
  }
}

// ── OCR recognition state ──

const confidencePresets = [
  { label: '宽松', value: 0.0 },
  { label: '均衡', value: 0.5 },
  { label: '严格', value: 0.7 },
  { label: '仅精确', value: 0.9 },
]

const ocrUploadRef = ref<any>(null)
const ocrUploading = ref(false)
const ocrResult = ref<OcrResult | null>(null)
const ocrBatchDialogVisible = ref(false)
const ocrFillDialogVisible = ref(false)
const ocrBatchThemeId = ref<number | null>(null)
const confidenceThreshold = ref(0.5)

const ocrBatchDefaults = computed(() => ({
  status: formData.value.status === 'draft' ? 'in_cabinet' as GoodsStatus : formData.value.status,
  location: formData.value.location ?? null,
  theme_id: ocrBatchThemeId.value,
  notes: formData.value.notes || null,
  purchase_date: formData.value.purchase_date || null,
  is_official: formData.value.is_official,
}))

const handleOcrFileChange = async (uploadFile: any) => {
  const file = uploadFile?.raw as File | undefined
  if (!file) return

  ocrUploading.value = true
  ocrResult.value = null
  try {
    const result = await recognizeOrderImage(file, confidenceThreshold.value)
    ocrResult.value = result
    if (isEditMode.value) {
      ocrFillDialogVisible.value = true
    } else {
      ocrBatchThemeId.value = await ensureThemeCreated()
      ocrBatchDialogVisible.value = true
    }
  } catch (err: any) {
    const detail = err?.response?.data?.detail || err?.message || 'OCR 识别失败'
    ElMessage.error(detail)
  } finally {
    ocrUploading.value = false
    ocrUploadRef.value?.clearFiles()
  }
}

const handleOcrBatchImported = () => {
  leaveAfterGoodsSave()
}

const handleOcrFillConfirm = (data: {
  name: string
  price: string
  quantity: number
  purchase_date: string
  is_official: boolean
  ipId: number | undefined
  characterIds: number[]
  categoryId: number | undefined
  raw_text: string
}) => {
  const fd = formData.value
  if (!fd.name && data.name) setGoodsName(data.name, 'external')
  if (fd.price === undefined && data.price !== undefined && data.price !== '') {
    const p = parseFloat(data.price)
    if (!isNaN(p)) fd.price = p
  }
  if (fd.quantity <= 1 && data.quantity > 1) fd.quantity = data.quantity
  if (!fd.purchase_date && data.purchase_date) fd.purchase_date = data.purchase_date
  fd.is_official = data.is_official
  if (fd.ip === undefined && data.ipId !== undefined) {
    fd.ip = data.ipId
    fd.characters = []
  }
  if (fd.characters.length === 0 && data.characterIds.length > 0) {
    fd.characters = data.characterIds
  }
  if (fd.category === undefined && data.categoryId !== undefined) {
    fd.category = data.categoryId
  }
  ElMessage.success('已填入识别结果')
}

// ── Re-edit main photo ──

const handleReEditMainPhoto = async () => {
  try {
    const url = (formData.value.main_photo || mainPhotoList.value?.[0]?.url || '').toString()
    if (!url) { ElMessage.warning('当前没有可编辑的主图'); return }

    const resp = await fetch(url)
    if (!resp.ok) throw new Error(`拉取图片失败（HTTP ${resp.status}）`)
    const blob = await resp.blob()
    const mime = blob.type || 'image/jpeg'
    const ext = mime.includes('/') ? mime.split('/')[1] : 'jpg'
    const file = new File([blob], `main_photo_${Date.now()}.${ext}`, { type: mime })
    openCropDialog(file, url)
  } catch (err: any) {
    ElMessage.error('重新编辑主图失败：' + (err?.message || '未知错误'))
  }
}

// ── Mobile / camera helpers ──

const isH5Mobile = computed(() => !Capacitor.isNativePlatform() && isMobile.value)
const isNativeMobile = computed(() => Capacitor.isNativePlatform() && isMobile.value)
const isMobileUploadActionSheet = computed(() => isNativeMobile.value || isH5Mobile.value)

const cameraInputRef = ref<HTMLInputElement | null>(null)
const albumInputRef = ref<HTMLInputElement | null>(null)
const photoSourceDrawerVisible = ref(false)

const chooseMainPhotoSource = () => { photoSourceDrawerVisible.value = true }

const handlePhotoFromCamera = async () => {
  photoSourceDrawerVisible.value = false
  if (isNativeMobile.value) {
    await pickMainPhotoFromNative(CameraSource.Camera)
  } else if (isH5Mobile.value) {
    cameraInputRef.value?.click()
  }
}

const handlePhotoFromAlbum = async () => {
  photoSourceDrawerVisible.value = false
  if (isNativeMobile.value) {
    await pickMainPhotoFromNative(CameraSource.Photos)
  } else if (isH5Mobile.value) {
    albumInputRef.value?.click()
  }
}

const handleH5MainPhotoPicked = (e: Event) => {
  const input = e.target as HTMLInputElement | null
  const file = input?.files?.[0]
  if (!file) return
  openCropDialog(file)
  if (input) input.value = ''
}

const pickMainPhotoFromNative = async (source: CameraSource) => {
  try {
    const photo = await Camera.getPhoto({ quality: 85, resultType: CameraResultType.Uri, source, correctOrientation: true })
    if (!photo.webPath) throw new Error('未获取到图片路径')
    const resp = await fetch(photo.webPath)
    const blob = await resp.blob()
    const mime = blob.type || 'image/jpeg'
    const ext = mime.includes('/') ? mime.split('/')[1] : 'jpg'
    const file = new File([blob], `main_photo_${Date.now()}.${ext}`, { type: mime })
    openCropDialog(file, photo.webPath)
  } catch (err: any) {
    const msg = err?.message || ''
    if (msg.includes('User cancelled') || msg.includes('canceled') || msg.includes('cancel')) return
    ElMessage.error('获取图片失败：' + (err?.message || '未知错误'))
  }
}

// ── Mobile dock scroll behavior ──

const mobileFormDockVisible = ref(false)
const MOBILE_FORM_DOCK_BOTTOM_THRESHOLD_PX = 100

const checkMobileFormDockScroll = () => {
  if (typeof window === 'undefined') return
  if (!isMobile.value) { mobileFormDockVisible.value = false; return }
  const scrollTop = window.pageYOffset || document.documentElement.scrollTop
  const windowHeight = window.innerHeight
  const documentHeight = document.documentElement.scrollHeight
  mobileFormDockVisible.value = (documentHeight - (scrollTop + windowHeight)) <= MOBILE_FORM_DOCK_BOTTOM_THRESHOLD_PX
}

const handleViewportChangeForDock = () => {
  void nextTick(() => checkMobileFormDockScroll())
}

// ── Mobile create wizard behavior ──

const scrollWizardToTop = () => {
  if (typeof window === 'undefined') return
  void nextTick(() => {
    const formElement = document.querySelector('.goods-form')
    const elementTop = formElement
      ? formElement.getBoundingClientRect().top + window.scrollY
      : 0
    const navbar = document.querySelector('.navbar')
    const navbarHeight = navbar?.getBoundingClientRect().height ?? 0
    const targetTop = Math.max(0, elementTop - navbarHeight - 12)
    try {
      window.scrollTo({
        top: targetTop,
        behavior: 'smooth',
      })
    } catch {
      try {
        window.scrollTo(0, targetTop)
      } catch {
        // Some embedded WebViews and test environments do not implement scrollTo.
      }
    }
  })
}

const validateCurrentWizardStep = async () => {
  const fields = currentWizardStep.value.validationFields
  if (fields.length === 0 || !formRef.value) return true

  try {
    await formRef.value.validateField(fields)
    return true
  } catch {
    return false
  }
}

const goPreviousWizardStep = () => {
  if (!useCreateWizard.value || isFirstWizardStep.value) return
  currentWizardStepIndex.value -= 1
  scrollWizardToTop()
}

const goNextWizardStep = async () => {
  if (!useCreateWizard.value || isLastWizardStep.value) return
  const valid = await validateCurrentWizardStep()
  if (!valid) return
  currentWizardStepIndex.value += 1
  scrollWizardToTop()
}

const handleWizardPrimaryAction = async () => {
  if (isLastWizardStep.value) {
    await submitByMode('publish')
    return
  }

  await goNextWizardStep()
}

// ── Submit logic ──

const runDraftValidation = () => {
  if (!formData.value.name?.trim()) { ElMessage.warning('草稿至少需要填写谷子名称'); return false }
  if (!formData.value.ip) { ElMessage.warning('草稿至少需要选择IP'); return false }
  if (!formData.value.category) { ElMessage.warning('草稿至少需要选择品类'); return false }
  return true
}

/**
 * 店铺字段校验，规则必须与后端 `GoodsDetailSerializer` 逐条对齐。
 *
 * - 格式与长度：草稿和发布都校验（格式错误的数据不该落库）；
 * - 平台必填、平台与链接一致：只在发布时校验，草稿本就允许半成品。
 */
const validateShopInput = (mode: 'draft' | 'publish') => {
  const shopUrl = normalizeShopUrl(formData.value.shop_url)
  const shopName = (formData.value.shop_name || '').trim()
  const platform = formData.value.shop_platform || ''

  if (shopUrl && !isValidShopUrl(shopUrl)) {
    ElMessage.warning(
      shopUrl.length > SHOP_URL_MAX_LENGTH
        ? `店铺链接不能超过 ${SHOP_URL_MAX_LENGTH} 个字符`
        : '店铺链接需是 http:// 或 https:// 开头的完整网址',
    )
    return false
  }

  if (mode === 'publish') {
    if (!platform && (shopName || shopUrl)) {
      ElMessage.warning('请选择店铺类型')
      return false
    }
    const mismatch = validateShopConsistency(platform, shopUrl)
    if (mismatch) {
      ElMessage.warning(mismatch)
      return false
    }
  }
  return true
}

const buildSubmitData = async (mode: 'draft' | 'publish'): Promise<GoodsInput> => {
  const themeId = await ensureThemeCreated()
  const restForm = {
    name: formData.value.name,
    ip: formData.value.ip,
    characters: formData.value.characters,
    category: formData.value.category,
    status: formData.value.status,
    location: formData.value.location,
    quantity: formData.value.quantity,
    price: formData.value.price,
    purchase_date: formData.value.purchase_date,
    is_official: formData.value.is_official,
    shop_platform: (formData.value.shop_platform || '') as ShopPlatform | '',
    shop_name: formData.value.shop_name.trim(),
    shop_url: formData.value.shop_url.trim() || null,
    notes: formData.value.notes,
  }
  const effectiveStatus: GoodsStatus = mode === 'draft' ? 'draft' : (restForm.status === 'draft' ? 'in_cabinet' : restForm.status)
  const submitData: GoodsInput = {
    ...restForm, status: effectiveStatus,
    price: restForm.price?.toString(),
    ip_id: restForm.ip!, character_ids: restForm.characters,
    category_id: restForm.category!, theme_id: themeId,
  }
  if (showAdminOwnerSelect.value && adminOwnerId.value) {
    submitData.user_id = adminOwnerId.value
  }
  if (!restForm.purchase_date) delete (submitData as any).purchase_date
  return submitData
}

const submitByMode = async (mode: 'draft' | 'publish') => {
  if (!formRef.value) return
  if (mode === 'publish') {
    const valid = await formRef.value.validate().catch(() => false)
    if (!valid) return
  } else if (!runDraftValidation()) {
    return
  }
  if (!validateShopInput(mode)) return

  submitting.value = true
  let submitData: GoodsInput | null = null
  try {
    submitData = await buildSubmitData(mode)

    if (route.params.id) {
      const id = route.params.id as string
      await updateGoods(id, submitData, { suppressGlobalError: true })
      goodsDetailStore.invalidateGoodsDetail(id)
      if (mainPhotoFile.value) await uploadMainPhoto(id, mainPhotoFile.value)
      await handleAdditionalPhotosUpload(id)
      await persistAdditionalPhotoOrder(id)
      await runNewThemePostSaveFlow(id, mode, submitData.theme_id ?? null)
      ElMessage.success(mode === 'draft' ? '草稿已保存' : '更新成功')
      rememberSubmittedLocation(submitData.location ?? null)
      leaveAfterGoodsSave()
    } else {
      const createPayload: GoodsInput = mode === 'publish' ? { ...submitData, merge_strategy: 'auto' } : submitData
      const result = sourceClubGoodsId.value
        ? await importClubGoods(sourceClubGoodsId.value, {
          status: submitData.status as GoodsStatus,
          quantity: submitData.quantity,
          name: submitData.name,
          ip_id: submitData.ip_id,
          category_id: submitData.category_id,
          character_ids: submitData.character_ids,
          theme_id: submitData.theme_id,
          price: submitData.price ?? null,
          purchase_date: submitData.purchase_date ?? null,
          notes: submitData.notes ?? null,
          is_official: submitData.is_official,
          source_photo_ids: getClubSourcePhotoIdsInDisplayOrder(),
          source_photo_labels: getClubSourcePhotoLabelOverrides(),
        })
        : await createGoods(createPayload, { suppressGlobalError: true })
      await onCreateOrMergeSuccess(result, mode, createPayload.theme_id ?? null)
    }
  } catch (err: any) {
    if (sourceClubGoodsId.value && err.response?.status === 409 && err.response?.data?.code === 'club_goods_already_imported' && submitData) {
      try {
        await ElMessageBox.confirm('谷仓内已有同一个社团的同一个，是否将数量加 1？', '重复导入', { type: 'warning', confirmButtonText: '数量 +1', cancelButtonText: '取消' })
        const result = await importClubGoods(sourceClubGoodsId.value, {
          status: submitData.status as GoodsStatus,
          quantity: submitData.quantity,
          name: submitData.name,
          ip_id: submitData.ip_id,
          category_id: submitData.category_id,
          character_ids: submitData.character_ids,
          theme_id: submitData.theme_id,
          price: submitData.price ?? null,
          purchase_date: submitData.purchase_date ?? null,
          notes: submitData.notes ?? null,
          is_official: submitData.is_official,
          source_photo_ids: getClubSourcePhotoIdsInDisplayOrder(),
          source_photo_labels: getClubSourcePhotoLabelOverrides(),
          confirm_duplicate: true,
        })
        await onCreateOrMergeSuccess(result, mode, submitData.theme_id ?? null)
      } catch (confirmError: any) {
        const wasCancelled = confirmError === 'cancel' || confirmError?.message === 'cancel'
        if (wasCancelled) {
          const queueId = currentClubImportQueueId()
          if (queueId && clubImportQueue.queueId === queueId) clubImportQueue.markPending(sourceClubGoodsId.value, '用户取消重复导入')
          ElMessage.info('已保留为待处理，可稍后继续导入')
        } else if (confirmError?.message) {
          const queueId = currentClubImportQueueId()
          if (queueId && clubImportQueue.queueId === queueId) clubImportQueue.markFailed(sourceClubGoodsId.value, confirmError.response?.data?.detail || confirmError.message)
          ElMessage.error(confirmError.response?.data?.detail || confirmError.message)
        }
      }
    } else if (mode === 'publish' && err.response?.status === 409) {
      const data = err.response?.data
      if (data?.code === 'goods_duplicate' && Array.isArray(data?.candidates) && submitData) {
        openDuplicateDialog(data.candidates, { ...submitData })
      } else {
        ElMessage.error(data?.detail || err.message || '提交失败')
      }
    } else if (err.response?.status === 400) {
      // DRF 字段级错误没有 detail，必须展平后带中文字段名展示
      ElMessage.warning(readApiErrorMessage(err, '请求参数错误'))
    } else {
      ElMessage.error(readApiErrorMessage(err, '提交失败'))
    }
  } finally {
    submitting.value = false
  }
}

const handleReset = () => {
  resetConfirmVisible.value = true
}

const cancelResetGoodsForm = () => {
  resetConfirmVisible.value = false
}

const confirmResetGoodsForm = () => {
  resetConfirmVisible.value = false
  formRef.value?.resetFields()
  sourceClubGoodsId.value = null
  dismissSuggestions()
  if (useCreateWizard.value) currentWizardStepIndex.value = 0
}

const resetForNewGoods = () => {
  formData.value = {
    name: '',
    ip: undefined,
    characters: [],
    category: undefined,
    theme: undefined,
    status: 'in_cabinet',
    location: undefined,
    quantity: 1,
    price: undefined,
    purchase_date: '',
    is_official: false,
    shop_platform: '' as ShopPlatform | '',
    shop_name: '',
    shop_url: '',
    notes: DEFAULT_NOTES_TEMPLATE,
    main_photo: '',
  }
  adminOwnerId.value = null
  sourceClubGoodsId.value = null
  mainPhotoFile.value = null
  releaseMainPhotoListUrls()
  mainPhotoList.value = []
  additionalPhotos.resetNewPhotos()
  setExistingPhotos([])
  hasUserEditedGoodsName.value = false
  lastAutoGeneratedName.value = ''
  isOfficialTouched.value = false
  activeThemeTemplatePayload.value = null
  selectedThemeImageIds.value = []
  appliedThemeImageIds.value = new Set()
  if (useCreateWizard.value) currentWizardStepIndex.value = 0
}

const handleCancel = () => {
  leaveConfirmVisible.value = true
}

const stayOnGoodsForm = () => {
  leaveConfirmVisible.value = false
}

const confirmLeaveGoodsForm = () => {
  leaveConfirmVisible.value = false
  const queueId = currentClubImportQueueId()
  if (queueId && sourceClubGoodsId.value && clubImportQueue.queueId === queueId) {
    clubImportQueue.markPending(sourceClubGoodsId.value)
    void router.push({ name: 'GoodsNew', query: { club_import_queue: queueId } })
    return
  }
  router.back()
}

const handleMobileMoreCommand = (command: string) => {
  if (command === 'cancel') void handleCancel()
  else if (command === 'reset') void handleReset()
}

const goDrafts = () => router.push({ name: 'GoodsDrafts' })

let lastRouteClubImportKey = ''
let routeClubImportRequestSequence = 0

const syncClubImportRoute = async () => {
  if (route.params.id) return
  const queueId = currentClubImportQueueId()
  if (queueId) clubImportQueue.hydrate(queueId)
  const clubIdValue = queryValue(route.query.club_id)
  const goodsIdValue = queryValue(route.query.club_goods_id)
  if (!clubIdValue || !goodsIdValue) {
    if (queueId && !isMobile.value) clubImportVisible.value = true
    return
  }
  const clubId = Number(clubIdValue)
  if (!Number.isInteger(clubId) || clubId <= 0) return
  const importKey = `${queueId || 'single'}:${clubId}:${goodsIdValue}`
  if (importKey === lastRouteClubImportKey) return
  lastRouteClubImportKey = importKey
  const sequence = ++routeClubImportRequestSequence
  resetForNewGoods()
  try {
    await loadClubImportTemplate(clubId, goodsIdValue)
    if (sequence !== routeClubImportRequestSequence) return
    ElMessage.success('已填充社团条目，可继续编辑后保存')
  } catch (error: any) {
    if (sequence !== routeClubImportRequestSequence) return
    const detail = error?.response?.data?.detail || error?.message || '导入模板加载失败'
    ElMessage.error(detail)
    if (queueId) clubImportQueue.markFailed(goodsIdValue, detail)
  }
}

watch(
  () => [route.params.id, route.query.club_import_queue, route.query.club_id, route.query.club_goods_id],
  () => { void syncClubImportRoute() },
)

watch(goodsId, (id, previousId) => {
  if (id === previousId) return
  if (!id) {
    editLoadSequence += 1
    isEditLoading.value = false
    editLoadError.value = null
    initialEditSnapshot = ''
    resetForNewGoods()
    return
  }
  void loadEditDetail(id)
})

watch(isMobile, () => {
  void initAdditionalPhotoSortable()
})

// ── Lifecycle ──

onMounted(async () => {
  handleViewportChangeForDock()
  window.addEventListener('resize', handleViewportChangeForDock)
  window.addEventListener('scroll', handleWindowScrollForDock, { passive: true })

  const metadataTask = loadMetadata().catch(() => {
    ElMessage.error('加载基础数据失败')
  })
  if (showAdminOwnerSelect.value) void searchAdminOwners('')
  void loadGoodsCrafts()
  const locationTask = locationStore.fetchNodes()
  const editTask = goodsId.value ? loadEditDetail(goodsId.value) : Promise.resolve()

  await Promise.allSettled([metadataTask, locationTask, editTask])
  await syncClubImportRoute()

  if (!route.params.id && !formData.value.notes) {
    formData.value.notes = DEFAULT_NOTES_TEMPLATE
  }

  await nextTick()
  await initAdditionalPhotoSortable()
  checkMobileFormDockScroll()
})

const handleWindowScrollForDock = () => { checkMobileFormDockScroll() }

onUnmounted(() => {
  destroyAdditionalPhotoSortable()
  if (suppressAdditionalPhotoClickTimer !== undefined) {
    window.clearTimeout(suppressAdditionalPhotoClickTimer)
  }
  window.removeEventListener('resize', handleViewportChangeForDock)
  window.removeEventListener('scroll', handleWindowScrollForDock)
  cleanupNewPhotos()
  releaseCropSourceUrl()
  releaseMainPhotoListUrls()
})
</script>

<style scoped>
.goods-form { padding: 24px; max-width: 1200px; margin: 0 auto; }
.goods-form-loading-shell {
  min-height: 520px;
  padding: 28px;
  border: 1px solid rgba(212, 175, 55, 0.24);
  border-radius: 20px;
  background: rgba(255, 255, 255, 0.88);
  box-shadow: 0 16px 40px rgba(28, 23, 12, 0.06);
}
.goods-form-load-error {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  justify-content: center;
  gap: 16px;
}
.goods-form--desktop-workbench { max-width: 1320px; padding: 20px 24px 24px; }
.goods-form--mobile-dock { padding-bottom: calc(100px + env(safe-area-inset-bottom, 0px)); }
.goods-form-header { margin-bottom: 16px; }
.goods-form-header--mobile { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
.goods-form-title-block { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.goods-form-header--mobile .goods-form-title-block { flex: 1; }
.goods-form-header-actions { display: flex; align-items: center; gap: 4px; flex-shrink: 0; }
.header-drafts-btn { padding: 6px 10px; font-size: 14px; }
.header-more-btn { font-size: 20px; }
.goods-form-title { font-size: 20px; font-weight: 600; color: var(--primary-gold); }
.goods-form--desktop-workbench .goods-form-header { margin-bottom: 14px; }
.goods-form-workbench { min-width: 0; }
.goods-form-main-column,
.goods-form-side-column { min-width: 0; display: flex; flex-direction: column; gap: 16px; }
.create-wizard-heading { display: flex; align-items: center; gap: 8px; min-width: 0; color: #909399; font-size: 12px; line-height: 1.2; }
.create-wizard-heading__step { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.create-wizard-heading__count { flex-shrink: 0; padding: 2px 7px; border-radius: 999px; background: rgba(212,175,55,0.1); color: var(--primary-gold-dark); font-weight: 700; }
.create-wizard-progress { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 6px; margin: 0 0 12px; padding: 8px; border-radius: 14px; background: rgba(255,255,255,0.96); border: 1px solid rgba(212,175,55,0.14); box-shadow: var(--shadow-sm); }
.create-wizard-progress__item { position: relative; min-width: 0; display: flex; flex-direction: column; align-items: center; gap: 4px; color: #a8abb2; }
.create-wizard-progress__item:not(:last-child)::after { content: ''; position: absolute; top: 12px; left: calc(50% + 13px); width: calc(100% - 20px); height: 1px; background: #e8eaf2; }
.create-wizard-progress__item.is-done:not(:last-child)::after, .create-wizard-progress__item.is-active:not(:last-child)::after { background: rgba(212,175,55,0.38); }
.create-wizard-progress__dot { position: relative; z-index: 1; width: 24px; height: 24px; border-radius: 50%; display: inline-flex; align-items: center; justify-content: center; background: #f3f4f8; color: #9ca3af; font-size: 12px; font-weight: 800; }
.create-wizard-progress__label { max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 11px; line-height: 1.2; }
.create-wizard-progress__item.is-active .create-wizard-progress__dot { color: #ffffff; background: linear-gradient(135deg, var(--primary-gold), var(--primary-gold-light)); box-shadow: 0 4px 12px rgba(212,175,55,0.26); }
.create-wizard-progress__item.is-active .create-wizard-progress__label { color: var(--primary-gold-dark); font-weight: 700; }
.create-wizard-progress__item.is-done .create-wizard-progress__dot { color: var(--primary-gold-dark); background: rgba(212,175,55,0.14); }
.goods-el-form { margin-top: 4px; }
.sticky-action-bar { margin-top: 12px; padding-bottom: env(safe-area-inset-bottom, 0); }
.sticky-action-inner { display: flex; flex-wrap: wrap; gap: 8px; justify-content: flex-end; align-items: center; }
.sticky-action-inner :deep(.el-button) { margin: 0; }
.goods-form--desktop-workbench .desktop-action-footer {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin: 14px -16px -16px;
  padding: 12px 16px 14px;
  border-top: 1px solid rgba(17,24,39,0.06);
  background: rgba(250,250,252,0.72);
}
.goods-form--desktop-workbench .desktop-action-footer__minor,
.goods-form--desktop-workbench .desktop-action-footer__primary {
  display: grid;
  gap: 10px;
}
.goods-form--desktop-workbench .desktop-action-footer__minor {
  grid-template-columns: repeat(4, minmax(0, 1fr));
}
.goods-form--desktop-workbench .desktop-action-footer__primary {
  grid-template-columns: repeat(2, minmax(0, 1fr));
}
.goods-form--desktop-workbench .desktop-action-btn {
  width: 100%;
  min-width: 0;
  margin: 0;
  font-weight: 600;
}
.goods-form--desktop-workbench .desktop-action-btn--minor {
  min-height: 32px;
  padding-right: 12px;
  padding-left: 12px;
  color: #606266;
  background: rgba(255,255,255,0.58);
  border-color: #e5e7ef;
  font-size: 13px;
}
.goods-form--desktop-workbench .desktop-action-btn--minor:hover,
.goods-form--desktop-workbench .desktop-action-btn--minor:focus {
  color: var(--primary-gold-dark);
  background: rgba(255,250,240,0.82);
  border-color: rgba(212,175,55,0.34);
}
.goods-form--desktop-workbench .desktop-action-btn--draft,
.goods-form--desktop-workbench .desktop-action-btn--publish {
  min-height: 38px;
}
.goods-form--desktop-workbench .desktop-action-btn--draft {
  color: var(--primary-gold-dark);
  background: #fffaf0;
  border-color: rgba(212,175,55,0.32);
}
.goods-form--desktop-workbench .desktop-action-btn--draft:hover,
.goods-form--desktop-workbench .desktop-action-btn--draft:focus {
  color: var(--primary-gold-dark);
  background: #fff4dc;
  border-color: rgba(212,175,55,0.48);
}
@media (max-width: 768px) {
  .sticky-action-inner { justify-content: center; }
  .sticky-action-inner :deep(.el-button) { padding: 8px 12px; font-size: 12px; }
}
.mobile-form-dock-wrap { position: fixed; left: 0; right: 0; bottom: calc(64px + env(safe-area-inset-bottom, 0px) + 8px); z-index: 999; pointer-events: none; background: transparent; transform: translateY(calc(100% + 24px)); opacity: 0; transition: transform 0.3s ease, opacity 0.3s ease; }
.mobile-form-dock-wrap--visible { transform: translateY(0); opacity: 1; }
.mobile-form-dock-stack { position: relative; display: flex; flex-direction: column; width: 100%; max-width: 1200px; margin: 0 auto; padding: 0 16px 10px; box-sizing: border-box; isolation: isolate; }
.mobile-form-dock-fade { position: absolute; z-index: 0; left: 50%; margin-left: -50vw; bottom: 0; width: 100vw; height: min(200px, 42vh); min-height: 140px; pointer-events: none; background: linear-gradient(to top, var(--secondary-gray) 0%, rgba(245,245,247,0.92) 28%, rgba(245,245,247,0.55) 55%, rgba(255,255,255,0) 100%); }
.mobile-form-dock-actions { position: relative; z-index: 1; display: flex; align-items: stretch; gap: 10px; width: 100%; pointer-events: auto; background: transparent; }
.mobile-form-dock-btn { flex: 1; min-height: 44px; margin: 0; border-radius: 999px !important; font-size: 14px; font-weight: 600; }
.goods-form .mobile-form-dock-wrap :deep(.mobile-form-dock-btn.el-button) { border-radius: 999px !important; }
.mobile-form-dock-btn--back { flex: 3; color: #606266 !important; background: #ffffff !important; border: 1px solid #e6e8ef !important; box-shadow: none !important; }
.mobile-form-dock-btn--back:hover, .mobile-form-dock-btn--back:focus { color: var(--primary-gold-dark) !important; background: #fffaf0 !important; border-color: rgba(212,175,55,0.4) !important; }
.mobile-form-dock-btn--draft { flex: 4; color: #a289ff !important; background: #f7f3ff !important; border: none !important; box-shadow: none !important; }
.mobile-form-dock-btn--draft:hover, .mobile-form-dock-btn--draft:focus { color: #a289ff !important; background: rgba(162,137,255,0.12) !important; border: none !important; }
.mobile-form-dock-btn--publish { flex: 6; --el-button-bg-color: var(--primary-gold); --el-button-border-color: var(--primary-gold); --el-button-hover-bg-color: var(--primary-gold-dark); --el-button-hover-border-color: var(--primary-gold-dark); --el-button-active-bg-color: var(--primary-gold-dark); --el-button-active-border-color: var(--primary-gold-dark); color: #ffffff !important; background-color: var(--primary-gold) !important; border-color: var(--primary-gold) !important; }
.mobile-form-dock-btn--publish:hover, .mobile-form-dock-btn--publish:focus { color: #ffffff !important; background-color: var(--primary-gold-dark) !important; border-color: var(--primary-gold-dark) !important; }
.mobile-form-dock-btn--subtle { color: var(--primary-gold-dark) !important; background: linear-gradient(180deg, rgba(255,255,255,0.94) 0%, rgba(251,247,238,0.9) 100%) !important; border: 1px solid rgba(212,175,55,0.38) !important; box-shadow: 0 8px 20px rgba(31,41,55,0.08), inset 0 1px 0 rgba(255,255,255,0.72) !important; text-shadow: none !important; backdrop-filter: blur(14px); -webkit-backdrop-filter: blur(14px); }
.mobile-form-dock-btn--subtle:hover, .mobile-form-dock-btn--subtle:focus { color: var(--primary-gold-dark) !important; background: linear-gradient(180deg, rgba(255,255,255,0.98) 0%, rgba(249,241,221,0.94) 100%) !important; border-color: rgba(212,175,55,0.48) !important; box-shadow: 0 9px 22px rgba(31,41,55,0.1), inset 0 1px 0 rgba(255,255,255,0.78) !important; }
.mobile-form-dock-btn--subtle:active { transform: translateY(1px) scale(0.99); box-shadow: 0 5px 14px rgba(31,41,55,0.08), inset 0 1px 0 rgba(255,255,255,0.62) !important; }
.mobile-form-dock-wrap--wizard { bottom: calc(64px + env(safe-area-inset-bottom, 0px) + 6px); }
.mobile-form-dock-wrap--wizard .mobile-form-dock-stack { padding-bottom: 8px; }
.mobile-form-dock-wrap--wizard .mobile-form-dock-fade { height: min(164px, 34vh); min-height: 116px; }
.mobile-form-dock-wrap--wizard .mobile-form-dock-actions { gap: 8px; }
.mobile-form-dock-wrap--wizard .mobile-form-dock-btn { min-height: 48px; }
@supports not (bottom: env(safe-area-inset-bottom)) { .mobile-form-dock-wrap { bottom: 72px; } }
.form-section { margin-bottom: 20px; padding: 16px 18px 18px; border-radius: 16px; background: #ffffff; box-shadow: 0 4px 16px rgba(0,0,0,0.04); border: 1px solid rgba(17,24,39,0.04); }
.goods-form--desktop-workbench .form-section {
  margin-bottom: 0;
  padding: 14px 16px 16px;
  border-radius: 14px;
  border-color: rgba(17,24,39,0.06);
  box-shadow: 0 3px 14px rgba(15,23,42,0.04);
}
.form-section--images { background: radial-gradient(circle at top left, #ffffff, #fafbff); }
.form-section-header { margin-bottom: 12px; display: flex; align-items: flex-start; gap: 10px; }
.form-section-header::before { content: none; }
.form-section-header-bar { flex: 0 0 3px; width: 3px; height: 20px; margin-top: 2px; border-radius: 999px; background: linear-gradient(180deg, var(--primary-gold), #d9c18a); }
.form-section-header-body { min-width: 0; display: flex; align-items: baseline; flex-wrap: wrap; gap: 4px 8px; }
.form-section-title { margin: 0; font-size: 18px; line-height: 1.25; font-weight: 600; color: #303133; }
.form-section-title-text { display: block; white-space: nowrap; word-break: keep-all; }
.form-section-subtitle { min-width: 0; margin: 0; font-size: 12px; line-height: 1.45; color: #909399; }
.goods-form--desktop-workbench .form-section-header { margin-bottom: 10px; }
.goods-form--desktop-workbench .form-section-header-bar { height: 18px; }
.goods-form--desktop-workbench .form-section-title { font-size: 17px; }
.form-section-header--stacked .form-section-header-body { flex-direction: column; align-items: flex-start; gap: 4px; }
.goods-form :deep(.el-form-item) { margin-bottom: 26px; }
.goods-form--desktop-workbench :deep(.el-form-item) { margin-bottom: 20px; }
.goods-form--desktop-workbench .form-section :deep(.el-form-item:last-child) { margin-bottom: 0; }
.goods-form--desktop-workbench :deep(.el-form-item__error) {
  position: static;
  margin-top: 4px;
  padding-top: 0;
  line-height: 1.35;
  white-space: normal;
}
.goods-form--desktop-workbench .meta-field-grid {
  row-gap: 18px;
}
.goods-form--desktop-workbench .meta-field-grid :deep(.el-form-item) {
  margin-bottom: 0;
}
/* 店铺三列与 meta-field-grid 同理：用栅格 row-gap 管间距。
   :last-child 归零会命中三个 el-col 内的唯一 el-form-item，行距会塌成 0 */
.goods-form .shop-field-row {
  row-gap: 18px;
  /* 店铺行与下方「工艺/备注」分属两个 el-row，行间默认无间距，
     不加这句「谷子工艺」的 label 会直接贴住店铺输入框底边 */
  margin-bottom: 18px;
}
.goods-form .shop-field-row :deep(.el-form-item) {
  margin-bottom: 0;
}
.goods-form .form-section--notes .shop-craft-item {
  margin-bottom: 20px;
}
.goods-form :deep(.el-input__wrapper), .goods-form :deep(.el-textarea__inner), .goods-form :deep(.el-select .el-input__wrapper), .goods-form :deep(.el-input-number__decrease), .goods-form :deep(.el-input-number__increase), .goods-form :deep(.el-date-editor.el-input__wrapper), .goods-form :deep(.el-date-editor.el-input) { border-radius: 10px; border-color: #e5e5e5; background-color: #ffffff; transition: border-color 0.16s ease, box-shadow 0.16s ease, background-color 0.16s ease; }
.goods-form :deep(.el-input__wrapper:hover), .goods-form :deep(.el-textarea__inner:hover), .goods-form :deep(.el-select .el-input__wrapper:hover), .goods-form :deep(.el-date-editor.el-input__wrapper:hover) { border-color: #d0d0d7; box-shadow: 0 0 0 1px rgba(208,208,215,0.3); }
.goods-form :deep(.el-input.is-focus .el-input__wrapper), .goods-form :deep(.el-select .el-input.is-focus .el-input__wrapper), .goods-form :deep(.el-textarea__inner:focus), .goods-form :deep(.el-date-editor.el-input__wrapper.is-active) { border-color: var(--primary-gold); box-shadow: 0 0 0 1px rgba(195,160,80,0.35), 0 10px 18px rgba(0,0,0,0.06); }
.goods-form :deep(.el-button) { border-radius: 10px; }
.goods-form :deep(.el-form-item__label) { color: #606266; font-weight: 500; font-size: 13px; }
.goods-form :deep(.el-form-item__label .el-form-item__required-star) { color: #f56c6c; font-size: 12px; margin-left: 2px; }
.goods-form :deep(.el-form-item.is-required .el-form-item__label) { position: relative; }
.location-shortcuts {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 8px;
}
.location-shortcut {
  max-width: 100%;
  min-height: 28px;
  padding: 5px 9px;
  border: 1px solid #e4e7ef;
  border-radius: 7px;
  color: #3f4654;
  background: linear-gradient(180deg, #ffffff 0%, #f7f8fb 100%);
  box-shadow: inset 0 1px 0 rgba(255,255,255,0.75);
  font-size: 12px;
  line-height: 1.2;
  cursor: pointer;
  transition: border-color 0.16s ease, color 0.16s ease, background 0.16s ease, transform 0.16s ease;
}
.location-shortcut:hover,
.location-shortcut:focus-visible {
  color: var(--primary-gold-dark);
  border-color: rgba(212,175,55,0.44);
  background: #fffaf0;
  outline: none;
  transform: translateY(-1px);
}
.location-shortcut--favorite {
  color: #735c10;
  border-color: rgba(212,175,55,0.34);
  background: linear-gradient(180deg, #fffdf6 0%, #fff5d7 100%);
}
.location-helper {
  margin-top: 6px;
  color: #909399;
  font-size: 12px;
  line-height: 1.45;
}
.shop-platform-option {
  display: inline-flex;
  align-items: center;
  gap: 8px;
}
.shop-platform-option__logo {
  width: 18px;
  height: 18px;
  display: block;
  flex: none;
}
.goods-form--desktop-workbench .form-section--images {
  overflow: hidden;
}
.goods-form-media-stack {
  display: flex;
  flex-direction: column;
  gap: 16px;
}
.goods-form-main-photo-pane,
.goods-form-additional-photos-pane {
  min-width: 0;
}
.goods-form--desktop-workbench .form-section--images :deep(.el-row) {
  margin-right: 0 !important;
  margin-left: 0 !important;
}
.goods-form--desktop-workbench .form-section--images :deep(.el-col) {
  padding-right: 0 !important;
  padding-left: 0 !important;
}
@media (min-width: 1100px) {
  .goods-form--desktop-workbench .goods-form-workbench {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(360px, 420px);
    gap: 20px;
    align-items: start;
  }
}
@media (min-width: 1440px) {
  .goods-form--desktop-workbench .goods-form-workbench {
    grid-template-columns: minmax(0, 1fr) minmax(380px, 440px);
  }
}
.field-with-icon { display: flex; align-items: center; gap: 8px; }
.field-icon { flex-shrink: 0; font-size: 16px; color: #909399; }
.category-chip { margin-top: 6px; display: inline-flex; align-items: center; gap: 8px; padding: 6px 10px; border-radius: 8px; background: #f7f7fb; border: 1px solid #ebeef5; font-size: 12px; color: #606266; }
.color-dot { width: 10px; height: 10px; border-radius: 50%; box-shadow: 0 0 0 1px #e0e0e0; }
.chip-text { white-space: nowrap; }
.main-photo-card-shell { display: block; width: 220px; }
.goods-form--desktop-workbench .main-photo-card-shell {
  width: min(220px, 100%);
}
.hide-upload-trigger :deep(.el-upload--picture-card) { display: none; }
.main-photo-trigger { display: inline-flex; align-items: center; justify-content: center; width: 100%; height: 100%; }
.main-photo-actions { width: 220px; margin-top: 14px; display: flex; justify-content: center; }
.goods-form--desktop-workbench .main-photo-actions {
  width: min(220px, 100%);
}
.main-photo-uploader :deep(.el-upload--picture-card) { width: 220px; height: 220px; border-radius: 16px; border: 1px dashed #e0e3f0; border-color: #e0e3f0; background: #fafbff; transition: border-color 0.16s ease, box-shadow 0.16s ease, background-color 0.16s ease, transform 0.16s ease; }
.main-photo-uploader :deep(.el-upload--picture-card:hover) { border-color: var(--primary-gold); background: #fdfaf3; box-shadow: 0 8px 18px rgba(0,0,0,0.06); transform: translateY(-1px); }
.main-photo-uploader :deep(.el-upload--picture-card .el-icon) { font-size: 26px; color: #b1b5c6; }
.main-photo-uploader :deep(.el-upload-list--picture-card) { display: block; width: 220px; }
.main-photo-uploader :deep(.el-upload-list--picture-card .el-upload-list__item) { width: 220px; height: 220px; margin: 0; border-radius: 16px; }
.main-photo-uploader :deep(.el-upload-list--picture-card .el-upload-list__item) { background: #fff; }
.main-photo-uploader :deep(.el-upload-list--picture-card .el-upload-list__item-thumbnail) { width: 100%; height: 100%; object-fit: contain; background: #fff; }
.goods-form--desktop-workbench .main-photo-uploader :deep(.el-upload--picture-card),
.goods-form--desktop-workbench .main-photo-uploader :deep(.el-upload-list--picture-card .el-upload-list__item) {
  width: min(220px, 100%);
  height: auto;
  aspect-ratio: 1;
}
.goods-form--desktop-workbench .main-photo-uploader :deep(.el-upload-list--picture-card) {
  width: min(220px, 100%);
}
.additional-photo-upload :deep(.el-upload--picture-card) { width: 120px; height: 120px; border-radius: 12px; border-style: dashed; border-width: 1px; border-color: #e7e9f4; background-color: #fbfbff; }
.goods-form--desktop-workbench .additional-photo-upload :deep(.el-upload--picture-card) {
  width: 120px;
  height: 120px;
}
:deep(.el-upload--picture-card) { border-color: var(--border-color); }
:deep(.el-upload--picture-card:hover) { border-color: var(--primary-gold); }
.additional-photos-section { width: 100%; }
.additional-photos-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(120px, 1fr)); gap: 16px; margin-bottom: 16px; }
.additional-photos-grid:empty { margin-bottom: 0; }
@media (max-width: 768px) { .additional-photos-grid { grid-template-columns: repeat(auto-fill, minmax(100px, 1fr)); gap: 12px; } }
.photo-item { position: relative; display: flex; flex-direction: column; gap: 8px; }
.additional-photos-grid--sortable .photo-item { cursor: grab; transition: opacity 0.16s ease, transform 0.16s ease; }
.additional-photos-grid--sorting .photo-item { cursor: grabbing; }
.photo-item--ghost { opacity: 0.32; }
.photo-item--ghost .photo-preview { border-color: var(--primary-gold); background: #fffaf0; }
.photo-item--chosen { z-index: 1; }
.photo-item--dragging { opacity: 0.72; cursor: grabbing; transform: scale(0.98); }
.photo-preview { width: 100%; height: 120px; border-radius: 10px; border: 1px solid var(--border-color); overflow: hidden; }
@media (max-width: 768px) { .photo-preview { height: 100px; } }
.photo-actions { display: flex; gap: 8px; align-items: center; }
.photo-label-input { flex: 1; }
.image-error { display: flex; align-items: center; justify-content: center; width: 100%; height: 100%; background-color: #f5f7fa; color: #909399; }
.additional-photo-upload { display: inline-block; }
.additional-photo-upload :deep(.el-upload--picture-card) { width: 120px; height: 120px; border-radius: 12px; border-style: dashed; }
.status-segmented { display: inline-flex; gap: 8px; }
.status-segmented :deep(.el-radio-button__inner) { border-radius: 999px !important; border: none; background-color: transparent; box-shadow: none; padding: 8px 14px; font-size: 13px; color: #606266; }
.status-segmented :deep(.el-radio-button:first-child .el-radio-button__inner), .status-segmented :deep(.el-radio-button:last-child .el-radio-button__inner) { border-radius: 999px !important; }
.status-segmented :deep(.el-radio-button__orig-radio:checked + .el-radio-button__inner) { background: linear-gradient(135deg, #a396ff 0%, var(--primary-gold) 100%); color: #ffffff; box-shadow: 0 8px 18px rgba(163,150,255,0.35); }
.status-segmented :deep(.el-radio-button__inner:hover) { background-color: rgba(0,0,0,0.03); }
.action-sheet-content { background: #f8f8f8; padding-bottom: env(safe-area-inset-bottom); }
.sheet-header { padding: 12px; text-align: center; font-size: 12px; color: #909399; background: #fff; border-bottom: 1px solid #f0f0f0; }
.sheet-menu { background: #fff; }
.sheet-item { padding: 16px; text-align: center; font-size: 16px; border-bottom: 1px solid #f5f5f5; color: #333; display: flex; align-items: center; justify-content: center; gap: 8px; cursor: pointer; }
.sheet-item:active { background: #f5f5f5; }
.sheet-cancel { margin-top: 8px; background: #fff; padding: 16px; text-align: center; font-size: 16px; color: #333; cursor: pointer; }
.sheet-cancel:active { background: #f5f5f5; }

:global(.goods-leave-dialog:not(.is-goods-leave-mobile) .el-dialog),
:global(.el-dialog.goods-leave-dialog:not(.is-goods-leave-mobile)),
:global(.goods-reset-dialog:not(.is-goods-reset-mobile) .el-dialog),
:global(.el-dialog.goods-reset-dialog:not(.is-goods-reset-mobile)) {
  border-radius: 24px;
  overflow: hidden;
}

.goods-leave-dialog :deep(.el-dialog__header),
.goods-reset-dialog :deep(.el-dialog__header) {
  padding: 14px 16px 0;
  margin: 0;
}

.goods-leave-dialog :deep(.el-dialog__title),
.goods-reset-dialog :deep(.el-dialog__title) {
  color: #303133;
  font-size: 16px;
  font-weight: 800;
}

.goods-leave-dialog :deep(.el-dialog__body),
.goods-reset-dialog :deep(.el-dialog__body) {
  padding: 14px 16px 6px;
}

.goods-leave-dialog :deep(.el-dialog__footer),
.goods-reset-dialog :deep(.el-dialog__footer) {
  padding: 6px 16px 16px;
}

.goods-leave-content,
.goods-reset-content {
  position: relative;
  display: grid;
  grid-template-columns: 42px minmax(0, 1fr);
  gap: 12px;
  align-items: start;
}

.goods-leave-close,
.goods-reset-close {
  position: absolute;
  top: 0;
  right: 0;
  z-index: 2;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 30px;
  height: 30px;
  padding: 0;
  border: 1px solid rgba(144, 147, 153, 0.18);
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.78);
  color: #675f73;
  font-size: 14px;
  cursor: pointer;
  transition:
    background-color var(--transition-fast),
    border-color var(--transition-fast),
    box-shadow var(--transition-fast),
    color var(--transition-fast);
}

.goods-leave-close:hover,
.goods-leave-close:focus-visible,
.goods-reset-close:hover,
.goods-reset-close:focus-visible {
  border-color: rgba(142, 125, 255, 0.36);
  background: #fff;
  box-shadow: 0 0 0 3px rgba(196, 181, 253, 0.2);
  color: var(--dialog-primary-hover);
  outline: none;
}

.goods-leave-icon,
.goods-reset-icon {
  width: 42px;
  height: 42px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border-radius: 14px;
  color: var(--dialog-primary);
  background:
    linear-gradient(135deg, rgba(212, 175, 55, 0.18), rgba(142, 125, 255, 0.16)),
    #fffaf0;
  box-shadow:
    inset 0 0 0 1px rgba(212, 175, 55, 0.2),
    0 8px 18px rgba(17, 24, 39, 0.08);
}

.goods-reset-icon {
  color: var(--dialog-warning-ink);
  background:
    linear-gradient(135deg, rgba(255, 186, 73, 0.18), rgba(142, 125, 255, 0.12)),
    #fff8eb;
}

.goods-leave-icon .el-icon,
.goods-reset-icon .el-icon {
  font-size: 20px;
}

.goods-leave-copy,
.goods-reset-copy {
  min-width: 0;
  padding-right: 34px;
}

.goods-leave-copy h3,
.goods-reset-copy h3 {
  margin: 0;
  color: #303133;
  font-size: 17px;
  font-weight: 800;
  line-height: 1.25;
}

.goods-leave-subtitle,
.goods-reset-subtitle {
  margin: 4px 0 0;
  color: #606266;
  font-size: 13px;
  line-height: 1.45;
}

.goods-leave-warning,
.goods-reset-warning {
  grid-column: 1 / -1;
  margin-top: 2px;
  padding: 9px 11px;
  border: 1px solid rgba(212, 175, 55, 0.18);
  border-radius: 11px;
  background: rgba(255, 250, 240, 0.86);
  color: #7a5a16;
  font-size: 12px;
  line-height: 1.5;
}

.goods-reset-warning {
  border-color: rgba(230, 162, 60, 0.22);
  background: rgba(255, 248, 235, 0.86);
  color: #8a5b0a;
}

.goods-leave-actions,
.goods-reset-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}

.goods-leave-actions .el-button,
.goods-reset-actions .el-button {
  min-width: 86px;
  min-height: 34px;
  margin: 0;
  border-radius: 10px;
  font-size: 13px;
  font-weight: 700;
}

.goods-leave-stay,
.goods-reset-cancel {
  color: #fff;
  background: linear-gradient(135deg, var(--dialog-primary) 0%, var(--dialog-primary-hover) 100%);
  border: none;
  box-shadow: 0 8px 18px rgba(91, 79, 214, 0.24);
}

.goods-leave-stay:hover,
.goods-leave-stay:focus-visible,
.goods-reset-cancel:hover,
.goods-reset-cancel:focus-visible {
  color: #fff;
  background: linear-gradient(135deg, var(--dialog-primary-hover) 0%, #493eb8 100%);
  box-shadow: 0 10px 22px rgba(91, 79, 214, 0.32);
}

.goods-leave-confirm,
.goods-reset-confirm {
  color: #fff;
  border: none;
  background: linear-gradient(135deg, var(--dialog-danger) 0%, var(--dialog-danger-hover) 100%);
  box-shadow: 0 8px 18px rgba(169, 47, 47, 0.22);
}

.goods-leave-confirm:hover,
.goods-leave-confirm:focus-visible,
.goods-reset-confirm:hover,
.goods-reset-confirm:focus-visible {
  color: #fff;
  background: linear-gradient(135deg, var(--dialog-danger-hover) 0%, #8f2424 100%);
  box-shadow: 0 10px 22px rgba(169, 47, 47, 0.3);
}

.duplicate-dialog :deep(.el-dialog__body) { padding-top: 12px; }
.duplicate-dialog-title { font-weight: 700; font-size: 1.125rem; color: var(--el-text-color-primary); }
.duplicate-dialog-desc { margin: 0 0 16px; font-size: 14px; color: #909399; line-height: 1.5; }
.duplicate-candidates-list { max-height: 320px; overflow-y: auto; display: flex; flex-direction: column; gap: 10px; }
.duplicate-candidate-card { display: flex; align-items: center; gap: 12px; padding: 12px 14px; border-radius: 10px; border: 2px solid transparent; background: var(--el-fill-color-blank); cursor: pointer; transition: border-color 0.2s, background-color 0.2s; }
.duplicate-candidate-card:hover { background: var(--el-fill-color-light); }
.duplicate-candidate-card.is-selected { border-color: #D4AF37; background: rgba(212,175,55,0.06); }
.duplicate-candidate-thumb { flex-shrink: 0; width: 40px; height: 40px; border-radius: 8px; background: var(--el-fill-color-light); border: 1px solid var(--el-border-color-lighter); overflow: hidden; display: flex; align-items: center; justify-content: center; }
.duplicate-candidate-thumb .candidate-thumb-img { width: 100%; height: 100%; }
.duplicate-candidate-thumb .candidate-thumb-placeholder { font-size: 11px; color: var(--el-text-color-placeholder); }
.duplicate-candidate-main { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 4px; }
.duplicate-candidate-card .candidate-name { font-size: 16px; font-weight: 500; color: #1a1a1a; }
.duplicate-candidate-card .candidate-meta { font-size: 12px; color: #909399; }
.duplicate-candidate-time { flex-shrink: 0; font-size: 12px; color: #909399; }
.duplicate-dialog-footer { display: flex; justify-content: flex-end; align-items: center; gap: 10px; }
.duplicate-dialog-footer .el-button:first-child { color: #606266; border-color: var(--el-border-color); }
.duplicate-dialog-footer .el-button:nth-child(2) { border-color: var(--el-border-color); }
.duplicate-dialog-footer .duplicate-merge-btn { background-color: #E2C04A; border-color: #E2C04A; color: #1a1a1a; }
.duplicate-dialog-footer .duplicate-merge-btn:hover, .duplicate-dialog-footer .duplicate-merge-btn:focus { background-color: #D9B83D; border-color: #D9B83D; color: #1a1a1a; }
.duplicate-dialog-footer .duplicate-merge-btn:disabled { background-color: var(--el-fill-color); border-color: var(--el-border-color-lighter); color: var(--el-text-color-placeholder); }

.theme-image-dialog :deep(.el-dialog__body) {
  padding-top: 12px;
  max-height: min(70vh, 640px);
  overflow-y: auto;
}

.theme-image-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(148px, 1fr));
  gap: 14px;
}

.theme-image-card {
  position: relative;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 8px;
  border: 2px solid transparent;
  border-radius: 14px;
  background: #ffffff;
  box-shadow: 0 8px 24px rgba(17, 24, 39, 0.08);
  cursor: pointer;
  transition:
    border-color 0.18s ease,
    box-shadow 0.18s ease,
    transform 0.18s ease;
}

.theme-image-card:hover {
  transform: translateY(-1px);
  box-shadow: 0 12px 28px rgba(17, 24, 39, 0.12);
}

.theme-image-card.is-selected {
  border-color: #D4AF37;
  box-shadow:
    0 12px 28px rgba(17, 24, 39, 0.12),
    0 0 0 3px rgba(212, 175, 55, 0.14);
}

.theme-image-card__checkbox {
  position: absolute;
  width: 1px;
  height: 1px;
  opacity: 0;
  pointer-events: none;
}

.theme-image-card__checkmark {
  position: absolute;
  z-index: 2;
  top: 14px;
  right: 14px;
  width: 22px;
  height: 22px;
  border-radius: 50%;
  border: 2px solid rgba(255, 255, 255, 0.92);
  background: rgba(17, 24, 39, 0.32);
  box-shadow: 0 4px 12px rgba(17, 24, 39, 0.18);
}

.theme-image-card.is-selected .theme-image-card__checkmark {
  background: #D4AF37;
}

.theme-image-card.is-selected .theme-image-card__checkmark::after {
  content: '';
  position: absolute;
  left: 6px;
  top: 3px;
  width: 6px;
  height: 11px;
  border: solid #ffffff;
  border-width: 0 2px 2px 0;
  transform: rotate(45deg);
}

.theme-image-card__media {
  width: 100%;
  aspect-ratio: 1;
  overflow: hidden;
  display: block;
  border-radius: 10px;
  background: #f5f7fa;
}

.theme-image-card__img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.theme-image-card__label {
  min-width: 0;
  overflow: hidden;
  color: #303133;
  font-size: 13px;
  font-weight: 600;
  line-height: 1.35;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.theme-image-dialog-footer {
  display: flex;
  justify-content: flex-end;
  align-items: center;
  gap: 10px;
}

@media (max-width: 768px), (pointer: coarse) and (orientation: portrait) and (max-width: 1200px) {
  .goods-form {
    padding: 16px;
  }

  .goods-form--mobile-dock {
    padding-bottom: calc(100px + env(safe-area-inset-bottom, 0px));
  }

  .sticky-action-inner {
    justify-content: center;
  }

  .sticky-action-inner :deep(.el-button) {
    padding: 8px 12px;
    font-size: 12px;
  }

  .mobile-form-dock-wrap {
    bottom: calc(64px + env(safe-area-inset-bottom, 0px) + 8px);
  }

  .mobile-form-dock-stack {
    max-width: 1200px;
    padding: 0 16px 10px;
  }

  .existing-photos,
  .new-photos {
    grid-template-columns: repeat(auto-fill, minmax(100px, 1fr));
    gap: 12px;
  }

  .photo-preview {
    height: 100px;
  }

  .theme-image-dialog :deep(.el-dialog) {
    width: min(94vw, 720px) !important;
  }

  .theme-image-grid {
    grid-template-columns: repeat(auto-fill, minmax(126px, 1fr));
    gap: 12px;
  }

  .theme-image-dialog-footer {
    flex-direction: column-reverse;
    align-items: stretch;
  }

  .theme-image-dialog-footer :deep(.el-button) {
    width: 100%;
    margin-left: 0;
  }

  :global(.el-overlay-dialog:has(.is-goods-leave-mobile)),
  :global(.el-overlay-dialog:has(.is-goods-reset-mobile)) {
    display: flex;
    align-items: flex-end;
    justify-content: center;
    padding: 0;
  }

  :global(.el-dialog.is-goods-leave-mobile),
  :global(.el-dialog.is-goods-reset-mobile) {
    width: 100vw !important;
    max-width: 100vw;
    margin: 0 !important;
    border-radius: 24px 24px 0 0;
    overflow: hidden;
    background:
      linear-gradient(180deg, rgba(255, 252, 246, 0.98) 0%, rgba(255, 255, 255, 0.98) 42%),
      #fff;
    box-shadow: 0 -16px 42px rgba(17, 24, 39, 0.18);
    animation: goods-leave-sheet-enter 0.28s cubic-bezier(0.2, 0.8, 0.2, 1) both;
    transform-origin: center bottom;
  }

  :global(.el-dialog.is-goods-reset-mobile) {
    animation-name: goods-reset-sheet-enter;
  }

  @keyframes goods-leave-sheet-enter {
    from {
      opacity: 0;
      transform: translate3d(0, 100%, 0);
    }

    to {
      opacity: 1;
      transform: translate3d(0, 0, 0);
    }
  }

  @keyframes goods-reset-sheet-enter {
    from {
      opacity: 0;
      transform: translate3d(0, 100%, 0);
    }

    to {
      opacity: 1;
      transform: translate3d(0, 0, 0);
    }
  }

  :global(.dialog-fade-leave-active .el-dialog.is-goods-leave-mobile),
  :global(.dialog-fade-leave-active .el-dialog.is-goods-reset-mobile) {
    animation: goods-leave-sheet-leave 0.22s cubic-bezier(0.4, 0, 1, 1) both;
  }

  :global(.dialog-fade-leave-active .el-dialog.is-goods-reset-mobile) {
    animation-name: goods-reset-sheet-leave;
  }

  @keyframes goods-leave-sheet-leave {
    from {
      opacity: 1;
      transform: translate3d(0, 0, 0);
    }

    to {
      opacity: 0;
      transform: translate3d(0, 100%, 0);
    }
  }

  @keyframes goods-reset-sheet-leave {
    from {
      opacity: 1;
      transform: translate3d(0, 0, 0);
    }

    to {
      opacity: 0;
      transform: translate3d(0, 100%, 0);
    }
  }

  :global(.el-dialog.is-goods-leave-mobile .el-dialog__header),
  :global(.el-dialog.is-goods-reset-mobile .el-dialog__header) {
    display: none;
  }

  :global(.el-dialog.is-goods-leave-mobile .el-dialog__body),
  :global(.el-dialog.is-goods-reset-mobile .el-dialog__body) {
    padding: 20px 18px 10px;
  }

  :global(.el-dialog.is-goods-leave-mobile .el-dialog__footer),
  :global(.el-dialog.is-goods-reset-mobile .el-dialog__footer) {
    padding: 0;
  }

  .goods-leave-content,
  .goods-reset-content {
    grid-template-columns: 48px minmax(0, 1fr);
    gap: 12px;
  }

  .goods-leave-icon,
  .goods-reset-icon {
    width: 48px;
    height: 48px;
    border-radius: 16px;
  }

  .goods-leave-copy h3,
  .goods-reset-copy h3 {
    font-size: 19px;
  }

  .goods-leave-subtitle,
  .goods-reset-subtitle {
    font-size: 13px;
  }

  .goods-leave-warning,
  .goods-reset-warning {
    margin-top: 2px;
    padding: 11px 12px;
    font-size: 12px;
  }

  .goods-leave-actions,
  .goods-reset-actions {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 10px;
    padding: 10px 18px calc(14px + env(safe-area-inset-bottom, 0px));
    border-top: 1px solid rgba(144, 147, 153, 0.12);
    background: rgba(255, 255, 255, 0.92);
    backdrop-filter: blur(14px);
  }

  .goods-leave-actions .el-button,
  .goods-reset-actions .el-button {
    width: 100%;
    min-height: 44px;
    font-size: 14px;
    font-weight: 800;
  }

  .goods-leave-stay,
  .goods-reset-cancel {
    order: 1;
  }

  .goods-leave-confirm,
  .goods-reset-confirm {
    order: 2;
  }
}

@media (max-width: 768px) and (prefers-reduced-motion: reduce), (pointer: coarse) and (orientation: portrait) and (max-width: 1200px) and (prefers-reduced-motion: reduce) {
  :global(.el-dialog.is-goods-leave-mobile),
  :global(.el-dialog.is-goods-reset-mobile),
  :global(.dialog-fade-leave-active .el-dialog.is-goods-leave-mobile),
  :global(.dialog-fade-leave-active .el-dialog.is-goods-reset-mobile) {
    animation: none;
  }
}

.goods-form--create-wizard {
  --mobile-main-photo-size: min(44vw, 168px);
  padding: 12px 16px calc(130px + env(safe-area-inset-bottom, 0px));
}

.goods-form--create-wizard .goods-form-header {
  margin-bottom: 10px;
}

.goods-form--create-wizard .goods-el-form {
  position: relative;
  margin-top: 0;
}

.goods-form--create-wizard .create-wizard-section-stage {
  transform-origin: top center;
  will-change: opacity, transform, filter;
}

.goods-form--create-wizard .create-wizard-section-enter-active,
.goods-form--create-wizard .create-wizard-section-leave-active {
  transition:
    opacity 0.28s ease,
    transform 0.34s cubic-bezier(0.22, 1, 0.36, 1),
    filter 0.3s ease;
}

.goods-form--create-wizard .create-wizard-section-leave-active {
  position: absolute;
  left: 0;
  right: 0;
  width: 100%;
  pointer-events: none;
}

.goods-form--create-wizard .create-wizard-section-enter-from {
  opacity: 0;
  transform: translate3d(18px, 10px, 0) scale(0.985);
  filter: blur(8px);
}

.goods-form--create-wizard .create-wizard-section-leave-to {
  opacity: 0;
  transform: translate3d(-12px, -8px, 0) scale(0.985);
  filter: blur(6px);
}

@media (prefers-reduced-motion: reduce) {
  .goods-form--create-wizard .create-wizard-section-enter-active,
  .goods-form--create-wizard .create-wizard-section-leave-active {
    transition: opacity 0.12s ease;
  }

  .goods-form--create-wizard .create-wizard-section-enter-from,
  .goods-form--create-wizard .create-wizard-section-leave-to {
    transform: none;
    filter: none;
  }
}

.goods-form--create-wizard .form-section {
  margin-bottom: 12px;
  padding: 16px 18px 20px;
  border-radius: var(--card-radius);
  box-shadow: var(--shadow-sm);
}

.goods-form--create-wizard .form-section-header {
  margin-bottom: 16px;
  align-items: flex-start;
}

.goods-form--create-wizard .form-section-title {
  font-size: 17px;
  line-height: 1.3;
}

.goods-form--create-wizard .form-section-subtitle {
  width: 100%;
  margin-left: 0;
  line-height: 1.45;
}

.goods-form--create-wizard :deep(.el-form-item) {
  margin-bottom: 20px;
}

.goods-form--create-wizard :deep(.el-form-item__error) {
  position: static;
  margin-top: 5px;
  padding-top: 0;
  line-height: 1.35;
  white-space: normal;
}

.goods-form--create-wizard .form-section :deep(.el-form-item:last-child) {
  margin-bottom: 0;
}

.goods-form--create-wizard .main-photo-card-shell,
.goods-form--create-wizard .main-photo-actions,
.goods-form--create-wizard .main-photo-uploader :deep(.el-upload-list--picture-card) {
  width: var(--mobile-main-photo-size);
}

.goods-form--create-wizard .main-photo-uploader :deep(.el-upload--picture-card),
.goods-form--create-wizard .main-photo-uploader :deep(.el-upload-list--picture-card .el-upload-list__item) {
  width: var(--mobile-main-photo-size);
  height: var(--mobile-main-photo-size);
  border-radius: 14px;
}

.goods-form--create-wizard .additional-photo-upload :deep(.el-upload--picture-card) {
  width: 104px;
  height: 104px;
}

.goods-form--create-wizard .existing-photos,
.goods-form--create-wizard .new-photos {
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
  margin-bottom: 12px;
}

.goods-form--create-wizard .photo-preview {
  height: 104px;
}

.goods-form--create-wizard .ocr-upload-trigger {
  min-height: 48px;
  padding: 12px 14px;
}

.goods-form--create-wizard .ocr-upload-trigger span {
  min-width: 0;
  line-height: 1.4;
  white-space: normal;
}

.goods-form--create-wizard .ocr-threshold-row {
  justify-content: space-between;
}

.goods-form--create-wizard .ocr-upload-hint {
  line-height: 1.5;
}

@media (max-width: 430px) {
  .goods-form--create-wizard .create-wizard-progress {
    gap: 4px;
    padding: 8px 6px;
  }

  .goods-form--create-wizard .create-wizard-progress__label {
    font-size: 10px;
  }

  .goods-form--create-wizard .form-section {
    padding: 16px 16px 20px;
  }
}

@media (max-width: 380px) {
  .goods-form--create-wizard {
    padding-right: 14px;
    padding-left: 14px;
  }

  .goods-form--create-wizard .create-wizard-progress__dot {
    width: 22px;
    height: 22px;
    font-size: 11px;
  }

  .goods-form--create-wizard .create-wizard-progress__item:not(:last-child)::after {
    top: 11px;
    left: calc(50% + 12px);
  }

  .goods-form--create-wizard .mobile-form-dock-btn {
    min-height: 46px;
    font-size: 13px;
  }
}

.ocr-upload-area { width: 100%; }
.ocr-threshold-row { display: flex; align-items: center; gap: 8px; margin-top: 8px; }
.ocr-threshold-label { font-size: 12px; color: #909399; white-space: nowrap; }
.ocr-uploader { width: 100%; }
.ocr-upload-trigger { display: flex; align-items: center; gap: 10px; padding: 14px 18px; border-radius: 12px; border: 1px dashed #d0d5dd; background: #fafbff; cursor: pointer; color: #606266; font-size: 14px; transition: border-color 0.2s, background-color 0.2s, box-shadow 0.2s; }
.ocr-upload-trigger:hover { border-color: var(--primary-gold); background: #fdfaf3; box-shadow: 0 4px 12px rgba(0,0,0,0.04); }
.ocr-upload-trigger.is-loading { border-color: var(--primary-gold); background: #fdfaf3; cursor: wait; }
.ocr-upload-trigger .is-loading { animation: rotating 1.2s linear infinite; }
@keyframes rotating { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }
.ocr-upload-hint { margin: 6px 0 0; font-size: 12px; color: #a8abb2; }

.classify-status {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-top: 8px;
  color: var(--el-text-color-secondary);
  font-size: 12px;
}

.classify-suggestions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  margin-top: 8px;
  padding: 8px 12px;
  background: var(--el-color-primary-light-9);
  border-radius: 8px;
  font-size: 13px;
}

.classify-suggestions__label {
  color: var(--el-text-color-secondary);
  font-size: 12px;
  margin-right: 2px;
}

.classify-suggestion-tag {
  cursor: pointer;
}

.classify-confidence {
  color: var(--el-text-color-secondary);
  font-size: 12px;
}

.classify-dismiss-btn {
  font-size: 12px;
  margin-left: 4px;
}
</style>
