from django.contrib import admin, messages

from .cover_cache import CoverCacheError, normalize_cover_input
from .models import (
    Category,
    Character,
    Goods,
    GoodsCraft,
    GoodsImageFingerprint,
    GoodsImageMatchAttempt,
    GuziImage,
    IP,
    IPKeyword,
    JournalBook,
    JournalPage,
    JournalPageVersion,
    Showcase,
    ShowcaseGoods,
    Theme,
    ThemeTemplate,
)



class IPKeywordInline(admin.TabularInline):
    model = IPKeyword
    extra = 1


@admin.register(IP)
class IPAdmin(admin.ModelAdmin):
    list_display = ("id", "name", "subject_type")
    list_filter = ("subject_type",)
    search_fields = ("name", "keywords__value")
    ordering = ("name",)
    inlines = [IPKeywordInline]

    def save_model(self, request, obj, form, change):
        """后台手填封面外链时也转存到本站（与外链不再入外的规则保持一致）。"""
        try:
            obj.cover_image = normalize_cover_input(obj.cover_image)
        except CoverCacheError as exc:
            messages.warning(
                request, f"封面未转存（{exc}），先保留原值"
            )
        super().save_model(request, obj, form, change)


@admin.register(Character)
class CharacterAdmin(admin.ModelAdmin):
    list_display = ("id", "name", "ip")
    list_filter = ("ip",)
    search_fields = ("name", "ip__name", "ip__keywords__value")
    autocomplete_fields = ("ip",)
    ordering = ("ip__name", "name")


@admin.register(Category)
class CategoryAdmin(admin.ModelAdmin):
    list_display = ("id", "name", "parent", "path_name", "shape_type", "color_tag", "order", "created_at")
    list_filter = ("parent", "shape_type", "created_at")
    search_fields = ("name", "path_name")
    autocomplete_fields = ("parent",)
    ordering = ("name",)


@admin.register(Theme)
class ThemeAdmin(admin.ModelAdmin):
    list_display = ("id", "name", "created_at")
    search_fields = ("name", "description")
    ordering = ("name",)


@admin.register(ThemeTemplate)
class ThemeTemplateAdmin(admin.ModelAdmin):
    list_display = ("id", "theme", "user", "ip", "is_official", "updated_at")
    search_fields = ("theme__name", "ip__name")
    autocomplete_fields = ("theme", "user", "ip")
    readonly_fields = ("created_at", "updated_at")


@admin.register(GoodsCraft)
class GoodsCraftAdmin(admin.ModelAdmin):
    list_display = ("id", "name", "order", "is_active", "created_at", "updated_at")
    list_filter = ("is_active", "created_at")
    search_fields = ("name",)
    ordering = ("order", "id")
    readonly_fields = ("created_at", "updated_at")


@admin.register(GoodsImageFingerprint)
class GoodsImageFingerprintAdmin(admin.ModelAdmin):
    list_display = ("goods", "algorithm_version", "embedding_dim", "updated_at")
    list_filter = ("algorithm_version",)
    search_fields = ("goods__name", "goods__user__username")
    readonly_fields = (
        "goods",
        "phash",
        "embedding",
        "embedding_dim",
        "algorithm_version",
        "source_name",
        "created_at",
        "updated_at",
    )
    ordering = ("-updated_at",)


@admin.register(GoodsImageMatchAttempt)
class GoodsImageMatchAttemptAdmin(admin.ModelAdmin):
    list_display = (
        "id",
        "user",
        "decision",
        "top_score",
        "feedback",
        "confirmed_goods",
        "created_at",
    )
    list_filter = ("decision", "feedback", "algorithm_version", "created_at")
    search_fields = ("user__username", "confirmed_goods__name")
    readonly_fields = (
        "id",
        "user",
        "decision",
        "algorithm_version",
        "top_score",
        "top_margin",
        "candidate_results",
        "created_at",
        "updated_at",
    )
    ordering = ("-created_at",)


class GuziImageInline(admin.TabularInline):
    model = GuziImage
    extra = 1


@admin.register(Goods)
class GoodsAdmin(admin.ModelAdmin):
    list_display = (
        "id",
        "name",
        "ip",
        "get_characters",
        "category",
        "location",
        "status",
        "quantity",
        "price",
        "purchase_date",
        "is_official",
        "shop_platform",
        "shop_name",
        "created_at",
        "order",
    )
    list_filter = (
        "ip",
        "characters",
        "category",
        "status",
        "is_official",
        "shop_platform",
        "location",
        "purchase_date",
        "created_at",
    )
    search_fields = (
        "name",
        "ip__name",
        "ip__keywords__value",
        "characters__name",
        "category__name",
        "location__path_name",
        "shop_name",
        "shop_url",
    )
    autocomplete_fields = ("ip", "characters", "category", "location")
    inlines = [GuziImageInline]
    readonly_fields = ("created_at", "updated_at")
    ordering = ("-created_at",)
    list_per_page = 50
    filter_horizontal = ("characters",)  # 使用水平选择器显示多对多关系

    def get_readonly_fields(self, request, obj=None):
        fields = list(super().get_readonly_fields(request, obj))
        if obj is not None:
            from apps.gamification.models import MetricEvent, MetricSourceState

            has_ledger = (
                MetricEvent.objects.filter(
                    source_type="goods",
                    source_id=str(obj.pk),
                ).exists()
                or MetricSourceState.objects.filter(
                    source_type="goods",
                    source_id=str(obj.pk),
                ).exists()
            )
            if has_ledger:
                fields.append("user")
        return tuple(fields)

    def get_characters(self, obj):
        """显示所有关联的角色名称"""
        return ", ".join([char.name for char in obj.characters.all()])

    get_characters.short_description = "角色"


class ShowcaseGoodsInline(admin.TabularInline):
    model = ShowcaseGoods
    extra = 1
    autocomplete_fields = ("goods",)


@admin.register(Showcase)
class ShowcaseAdmin(admin.ModelAdmin):
    list_display = ("id", "name", "order", "is_public", "created_at")
    list_filter = ("is_public", "created_at")
    search_fields = ("name", "description")
    ordering = ("order", "-created_at")
    readonly_fields = ("created_at", "updated_at")
    inlines = [ShowcaseGoodsInline]


@admin.register(ShowcaseGoods)
class ShowcaseGoodsAdmin(admin.ModelAdmin):
    list_display = ("id", "showcase", "goods", "order", "created_at")
    list_filter = ("showcase", "created_at")
    search_fields = ("showcase__name", "goods__name")
    autocomplete_fields = ("showcase", "goods")
    ordering = ("showcase", "order", "-created_at")


class JournalPageInline(admin.TabularInline):
    model = JournalPage
    extra = 0
    readonly_fields = ("created_at", "updated_at")


class JournalPageVersionInline(admin.TabularInline):
    model = JournalPageVersion
    extra = 0
    readonly_fields = ("version_no", "content", "preview_image", "created_at")
    can_delete = False


@admin.register(JournalBook)
class JournalBookAdmin(admin.ModelAdmin):
    list_display = ("id", "title", "user", "order", "updated_at")
    list_filter = ("created_at", "updated_at")
    search_fields = ("title", "description", "user__username")
    autocomplete_fields = ("user",)
    readonly_fields = ("created_at", "updated_at")
    ordering = ("order", "-updated_at")
    inlines = [JournalPageInline]


@admin.register(JournalPage)
class JournalPageAdmin(admin.ModelAdmin):
    list_display = ("id", "book", "title", "page_no", "updated_at")
    list_filter = ("created_at", "updated_at")
    search_fields = ("book__title", "title")
    autocomplete_fields = ("book",)
    readonly_fields = ("created_at", "updated_at")
    ordering = ("book", "page_no")
    inlines = [JournalPageVersionInline]


@admin.register(JournalPageVersion)
class JournalPageVersionAdmin(admin.ModelAdmin):
    list_display = ("id", "page", "version_no", "created_at")
    list_filter = ("created_at",)
    search_fields = ("page__title", "page__book__title")
    autocomplete_fields = ("page",)
    readonly_fields = ("created_at",)
    ordering = ("page", "-version_no")

