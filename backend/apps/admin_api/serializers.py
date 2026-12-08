from __future__ import annotations

from django.db import transaction
from rest_framework import serializers

from apps.users.models import Role, User

from .models import AdminAuditLog


class AdminRoleSerializer(serializers.ModelSerializer):
    class Meta:
        model = Role
        fields = ("id", "name", "created_at")


class AdminUserSerializer(serializers.ModelSerializer):
    """列表 / 详情：不含密码。"""

    role = AdminRoleSerializer(read_only=True)
    club_name = serializers.SerializerMethodField()
    application_reason = serializers.SerializerMethodField()
    club_id = serializers.SerializerMethodField()
    club_description = serializers.SerializerMethodField()
    club_contact_name = serializers.SerializerMethodField()
    club_contact_phone = serializers.SerializerMethodField()
    club_contact_email = serializers.SerializerMethodField()
    club_address = serializers.SerializerMethodField()
    goods_count = serializers.IntegerField(read_only=True, default=0)
    theme_count = serializers.IntegerField(read_only=True, default=0)

    class Meta:
        model = User
        fields = (
            "id",
            "username",
            "role",
            "is_active",
            "created_at",
            "updated_at",
            "account_type",
            "approval_status",
            "club_name",
            "application_reason",
            "club_id",
            "club_description",
            "club_contact_name",
            "club_contact_phone",
            "club_contact_email",
            "club_address",
            "goods_count",
            "theme_count",
        )
        read_only_fields = fields

    def _club(self, obj):
        return getattr(obj, "club_profile", None)

    def get_club_name(self, obj):
        club = self._club(obj)
        return club.name if club else None

    def get_application_reason(self, obj):
        club = self._club(obj)
        return club.application_reason if club else None

    def get_club_id(self, obj):
        club = self._club(obj)
        return club.id if club else None

    def get_club_description(self, obj):
        club = self._club(obj)
        return club.description if club else None

    def get_club_contact_name(self, obj):
        club = self._club(obj)
        return club.contact_name if club else None

    def get_club_contact_phone(self, obj):
        club = self._club(obj)
        return club.contact_phone if club else None

    def get_club_contact_email(self, obj):
        club = self._club(obj)
        return club.contact_email if club else None

    def get_club_address(self, obj):
        club = self._club(obj)
        return club.address if club else None


class AdminUserCreateSerializer(serializers.ModelSerializer):
    password = serializers.CharField(min_length=6, max_length=128, write_only=True)
    role_id = serializers.PrimaryKeyRelatedField(
        queryset=Role.objects.all(),
        source="role",
        write_only=True,
    )

    class Meta:
        model = User
        fields = ("username", "password", "role_id")

    def validate_username(self, value: str) -> str:
        v = (value or "").strip()
        if not v:
            raise serializers.ValidationError("username 不能为空")
        if User.objects.filter(username=v).exists():
            raise serializers.ValidationError("username 已存在")
        return v

    @transaction.atomic
    def create(self, validated_data):
        password = validated_data.pop("password")
        user = User(**validated_data)
        user.set_password(password)
        user.save()
        return user


class AdminUserUpdateSerializer(serializers.ModelSerializer):
    role_id = serializers.PrimaryKeyRelatedField(
        queryset=Role.objects.all(),
        source="role",
        required=False,
        allow_null=False,
    )
    password = serializers.CharField(
        min_length=6,
        max_length=128,
        write_only=True,
        required=False,
        allow_blank=False,
    )

    class Meta:
        model = User
        fields = ("role_id", "is_active", "password")

    def update(self, instance, validated_data):
        password = validated_data.pop("password", None)
        revoke_tokens = bool(password)
        if (
            "is_active" in validated_data
            and instance.is_active
            and not validated_data["is_active"]
        ):
            revoke_tokens = True
        for attr, value in validated_data.items():
            setattr(instance, attr, value)
        if password:
            instance.set_password(password)
        instance.save()
        if revoke_tokens:
            instance.revoke_tokens()
        return instance


# ==================== BGM 自动同步 ====================

from apps.goods.models import (  # noqa: E402
    BGMSyncJob,
    BGMSyncJobItem,
    BGMSyncSettings,
    Character,
    Category,
    Goods,
    GoodsCraft,
    IP,
    Theme,
)
from apps.goods.serializers import (  # noqa: E402
    CategorySimpleSerializer,
    CharacterSimpleSerializer,
    GoodsListSerializer,
    IPSimpleSerializer,
    ThemeSimpleSerializer,
)


class AdminGoodsListSerializer(GoodsListSerializer):
    class Meta(GoodsListSerializer.Meta):
        fields = GoodsListSerializer.Meta.fields + (
            "price",
            "purchase_date",
            "created_at",
            "updated_at",
            # 店铺字段拆出后，后台列表/导出需要能看到并筛选
            "shop_platform",
            "shop_name",
            "shop_url",
        )


class AdminIPListSerializer(IPSimpleSerializer):
    goods_count = serializers.IntegerField(read_only=True, default=0)
    user = serializers.SerializerMethodField()

    class Meta(IPSimpleSerializer.Meta):
        fields = IPSimpleSerializer.Meta.fields + ("goods_count", "created_at", "user")

    def get_user(self, obj):
        """归属用户：官方 IP 为 None，个人 IP 为 {id, username}。

        后台列表是唯一能看到他人个人 IP 的地方：用归属列区分「官方目录」与
        「用户自建」，前端据此把个人行降级为只读（编辑/删除走 /api/ips/，
        那边对他人个人 IP 已经收敛为 404）。
        """
        if not obj.user_id:
            return None
        return {"id": obj.user_id, "username": obj.user.username}


class AdminCharacterListSerializer(CharacterSimpleSerializer):
    created_at = serializers.DateTimeField(read_only=True)

    class Meta(CharacterSimpleSerializer.Meta):
        fields = CharacterSimpleSerializer.Meta.fields + ("created_at",)


class AdminThemeListSerializer(ThemeSimpleSerializer):
    user = serializers.SerializerMethodField()
    goods_count = serializers.IntegerField(read_only=True, default=0)
    image_count = serializers.IntegerField(read_only=True, default=0)
    has_template = serializers.SerializerMethodField()

    class Meta(ThemeSimpleSerializer.Meta):
        fields = ThemeSimpleSerializer.Meta.fields + (
            "user",
            "goods_count",
            "image_count",
            "has_template",
        )

    def get_user(self, obj):
        if not obj.user_id:
            return None
        return {
            "id": obj.user_id,
            "username": obj.user.username,
        }

    def get_has_template(self, obj):
        return hasattr(obj, "template")


class AdminCategoryListSerializer(CategorySimpleSerializer):
    pass


class AdminAuditLogSerializer(serializers.ModelSerializer):
    actor_name = serializers.CharField(source="actor.username", read_only=True, default=None)
    actor_id = serializers.IntegerField(read_only=True, allow_null=True)
    subject_user_id = serializers.IntegerField(read_only=True, allow_null=True)
    subject_username = serializers.CharField(
        source="subject_user.username",
        read_only=True,
        default=None,
    )
    display_actor = serializers.SerializerMethodField()

    class Meta:
        model = AdminAuditLog
        fields = (
            "id",
            "actor_id",
            "actor_name",
            "actor_username",
            "display_actor",
            "log_type",
            "outcome",
            "subject_user_id",
            "subject_username",
            "action",
            "resource_type",
            "resource_id",
            "resource_ids",
            "summary",
            "changes",
            "http_method",
            "path",
            "status_code",
            "request_id",
            "user_agent",
            "ip_address",
            "created_at",
        )
        read_only_fields = fields

    def get_display_actor(self, obj) -> str:
        """优先展示快照用户名，账号被删除或来自 Django Admin 时仍可读。"""
        return (
            obj.actor_username
            or getattr(obj.actor, "username", "")
            or "已删除账号"
        )


class AdminBulkActionSerializer(serializers.Serializer):
    ids = serializers.ListField(
        child=serializers.CharField(max_length=100),
        allow_empty=False,
        max_length=1000,
    )
    action = serializers.CharField(max_length=50)
    role_id = serializers.IntegerField(required=False)
    status = serializers.CharField(required=False, max_length=30)
    category_id = serializers.IntegerField(required=False, allow_null=True)
    theme_id = serializers.IntegerField(required=False, allow_null=True)
    is_active = serializers.BooleanField(required=False)

    def validate_ids(self, value):
        if len(value) != len(set(value)):
            raise serializers.ValidationError("ids 不能包含重复项")
        return value


class BGMSyncSettingsSerializer(serializers.ModelSerializer):
    """BGM 自动同步全局配置（单例）。"""

    bound_ip_count = serializers.SerializerMethodField(help_text="已绑定 bgm_subject_id 的 IP 数量")

    class Meta:
        model = BGMSyncSettings
        fields = (
            "auto_sync_enabled",
            "frequency",
            "last_run_at",
            "next_run_at",
            "concurrency_limit",
            "request_interval_ms",
            "updated_at",
            "bound_ip_count",
        )
        read_only_fields = ("last_run_at", "next_run_at", "updated_at", "bound_ip_count")

    def get_bound_ip_count(self, obj):
        from apps.goods.models import IP
        return IP.objects.filter(bgm_subject_id__isnull=False).count()

    def update(self, instance, validated_data):
        """同步 next_run_at 与 auto_sync_enabled 的状态：
        - 关闭自动同步 → 清空 next_run_at，避免 UI 显示过期/无效的下次时间；
        - 重新开启 → 立即排一次（next_run_at 设为当前时间，下个 tick 触发）；
        - frequency 调整时如果之前开启状态，按新频率重算 next_run_at。
        """
        from apps.goods.bgm_auto_sync import compute_next_run_at
        from django.utils import timezone

        prev_enabled = instance.auto_sync_enabled
        prev_frequency = instance.frequency
        instance = super().update(instance, validated_data)

        new_enabled = instance.auto_sync_enabled
        new_frequency = instance.frequency
        changed_fields = []

        if not new_enabled:
            # 关闭：清空下次执行时间，保持 UI 与调度器一致。
            if instance.next_run_at is not None:
                instance.next_run_at = None
                changed_fields.append("next_run_at")
        else:
            if not prev_enabled:
                # 从关闭切换到开启：让调度器在下个 tick 立即触发一次。
                instance.next_run_at = timezone.now()
                changed_fields.append("next_run_at")
            elif new_frequency != prev_frequency and instance.last_run_at is not None:
                # 频率变更：按新频率从 last_run_at 重新推算。
                instance.next_run_at = compute_next_run_at(
                    new_frequency, instance.last_run_at
                )
                changed_fields.append("next_run_at")

        if changed_fields:
            instance.save(update_fields=changed_fields + ["updated_at"])
        return instance


class AdminGoodsCraftSerializer(serializers.ModelSerializer):
    """Admin CRUD serializer for goods craft dictionary entries."""

    class Meta:
        model = GoodsCraft
        fields = ("id", "name", "order", "is_active", "created_at", "updated_at")
        read_only_fields = ("id", "created_at", "updated_at")

    def validate_name(self, value: str) -> str:
        name = (value or "").strip()
        if not name:
            raise serializers.ValidationError("工艺名称不能为空")
        queryset = GoodsCraft.objects.filter(name=name)
        if self.instance is not None:
            queryset = queryset.exclude(pk=self.instance.pk)
        if queryset.exists():
            raise serializers.ValidationError("工艺名称已存在")
        return name


class BGMSyncJobListSerializer(serializers.ModelSerializer):
    """任务历史列表（不含 items 明细）。"""

    triggered_by = serializers.CharField(source="triggered_by.username", read_only=True, default=None)
    duration_ms = serializers.SerializerMethodField()

    class Meta:
        model = BGMSyncJob
        fields = (
            "id",
            "trigger",
            "status",
            "started_at",
            "finished_at",
            "triggered_by",
            "total_ips",
            "success_count",
            "failed_count",
            "skipped_count",
            "created_total",
            "linked_total",
            "duration_ms",
            "error_message",
        )

    def get_duration_ms(self, obj):
        if obj.finished_at and obj.started_at:
            return int((obj.finished_at - obj.started_at).total_seconds() * 1000)
        return None


class BGMSyncJobItemSerializer(serializers.ModelSerializer):
    """单 IP 同步明细。"""

    class Meta:
        model = BGMSyncJobItem
        fields = (
            "id",
            "ip",
            "ip_name_snapshot",
            "bgm_subject_id",
            "status",
            "created_count",
            "linked_count",
            "subject_type_updated",
            "error_message",
            "duration_ms",
            "created_at",
        )


class BGMSyncJobDetailSerializer(BGMSyncJobListSerializer):
    """任务详情（含 items 概要统计，明细分页单独接口取）。"""

    class Meta(BGMSyncJobListSerializer.Meta):
        fields = BGMSyncJobListSerializer.Meta.fields
