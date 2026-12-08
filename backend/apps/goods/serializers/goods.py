"""
谷子（Goods）相关的序列化器
"""
from rest_framework import serializers

from apps.users.models import User as UserModel
from ..models import Category, Character, Goods, GuziImage, IP, Theme
from apps.location.models import StorageNode
from core.permissions import is_admin
from ..shop import (
    SHOP_PLATFORMS,
    SHOP_URL_MAX_LENGTH,
    normalize_shop_name,
    normalize_shop_platform,
    normalize_shop_url,
    shop_info_missing_platform,
    validate_shop_consistency,
)
from ..utils import compress_image
from .category import CategorySimpleSerializer
from .character import CharacterSimpleSerializer
from .fields import ImageUploadField
from .ip import IPSimpleSerializer
from .theme import ThemeSimpleSerializer


_SHOP_FIELDS = frozenset({"shop_platform", "shop_name", "shop_url"})


def _is_draft_status(value):
    if value is None:
        return False
    try:
        return str(value).lower() == "draft"
    except Exception:
        return False


class GuziImageSerializer(serializers.ModelSerializer):
    class Meta:
        model = GuziImage
        fields = ("id", "image", "label", "order")
        read_only_fields = ("order",)

    def create(self, validated_data):
        """创建补充图片时自动压缩"""
        image = validated_data.get('image')
        if image:
            compressed_image = compress_image(image, max_size_kb=300)
            if compressed_image:
                validated_data['image'] = compressed_image
        return super().create(validated_data)

    def update(self, instance, validated_data):
        """更新补充图片时自动压缩"""
        image = validated_data.get('image')
        if image:
            compressed_image = compress_image(image, max_size_kb=300)
            if compressed_image:
                validated_data['image'] = compressed_image
        return super().update(instance, validated_data)


class GoodsDuplicateCandidateSerializer(serializers.ModelSerializer):
    """
    用于 409 冲突响应中的候选谷子列表，仅包含展示与选择所需字段。
    """
    ip = IPSimpleSerializer(read_only=True)
    characters = CharacterSimpleSerializer(many=True, read_only=True)
    main_photo_url = serializers.SerializerMethodField(help_text="重复谷子的主图链接（绝对 URL）")

    class Meta:
        model = Goods
        fields = (
            "id",
            "name",
            "quantity",
            "ip",
            "characters",
            "purchase_date",
            "price",
            "created_at",
            "main_photo_url",
        )

    def get_main_photo_url(self, obj):
        main_photo = getattr(obj, "main_photo", None)
        if not main_photo or not main_photo.name:
            return None
        try:
            url = main_photo.url
        except Exception:
            return None
        request = self.context.get("request")
        if request and url:
            return request.build_absolute_uri(url)
        return url


class GoodsListSerializer(serializers.ModelSerializer):
    """
    列表用"瘦身"序列化器，仅返回检索页所需字段。
    """

    ip = IPSimpleSerializer(read_only=True)
    characters = CharacterSimpleSerializer(many=True, read_only=True)
    category = CategorySimpleSerializer(read_only=True)
    theme = ThemeSimpleSerializer(read_only=True)
    location_path = serializers.SerializerMethodField()
    # 列表页新增：所属用户（只返回必要信息）
    user = serializers.SerializerMethodField(read_only=True)

    class Meta:
        model = Goods
        fields = (
            "id",
            "name",
            "user",
            "ip",
            "characters",
            "category",
            "theme",
            "location_path",
            "main_photo",
            "status",
            "quantity",
            "is_official",
            "order",  # 自定义排序值
        )

    def get_user(self, obj):
        user = getattr(obj, "user", None)
        if not user:
            return None
        return {
            "id": user.id,
            "username": getattr(user, "username", None),
            "account_type": getattr(user, "account_type", None),
        }

    def get_location_path(self, obj):
        if obj.location:
            return obj.location.path_name or obj.location.name
        return None


class GoodsDetailSerializer(serializers.ModelSerializer):
    """
    详情页序列化器，返回完整信息及补充图片。
    """

    ip = IPSimpleSerializer(read_only=True)
    ip_id = serializers.PrimaryKeyRelatedField(
        queryset=IP.objects.all(),
        source="ip",
        write_only=True,
        required=False,
        help_text="所属IP作品ID",
    )
    characters = CharacterSimpleSerializer(many=True, read_only=True)
    character_ids = serializers.PrimaryKeyRelatedField(
        queryset=Character.objects.all(),
        many=True,
        source="characters",
        write_only=True,
        required=False,
        help_text="关联角色ID列表，例如：[5, 6] 表示同时关联流萤和花火",
    )
    category = CategorySimpleSerializer(read_only=True)
    category_id = serializers.PrimaryKeyRelatedField(
        queryset=Category.objects.all(),
        source="category",
        write_only=True,
        required=False,
        help_text="品类ID",
    )
    theme = ThemeSimpleSerializer(read_only=True)
    theme_id = serializers.PrimaryKeyRelatedField(
        queryset=Theme.objects.all(),
        source="theme",
        write_only=True,
        required=False,
        allow_null=True,
        help_text="主题ID（可选）",
    )
    location = serializers.PrimaryKeyRelatedField(
        queryset=StorageNode.objects.all(),
        required=False,
        allow_null=True,
        help_text="位置节点ID（可选）",
    )
    merge_strategy = serializers.ChoiceField(
        choices=["auto", "new", "merge"],
        default="auto",
        write_only=True,
        required=False,
        help_text="auto：检测到重复则返回409+候选；new：不检测重复始终新建；merge：合并到已有（多候选时需传 merge_target_id）",
    )
    merge_target_id = serializers.UUIDField(
        write_only=True,
        required=False,
        allow_null=True,
        help_text="merge_strategy=merge 且候选多于一条时必填，指定要合并到的目标谷子ID",
    )
    user_id = serializers.PrimaryKeyRelatedField(
        queryset=UserModel.objects.all(),
        write_only=True,
        required=False,
        help_text="仅管理员：指定谷子归属用户；省略则归属当前登录用户",
    )
    # 详情页新增：返回所属用户对象（仅用于展示）
    user = serializers.SerializerMethodField(read_only=True)
    location_path = serializers.SerializerMethodField()
    additional_photos = GuziImageSerializer(many=True, read_only=True)
    # 店铺三字段显式声明：模型的 URLField 会让 DRF 自动生成 URLField，其
    # Django URLValidator 先于自定义校验抛出英文 "Enter a valid URL."，
    # 前端只能拿到不可读的字段错误。这里改用 CharField + 自有规则。
    shop_platform = serializers.ChoiceField(
        choices=SHOP_PLATFORMS,
        required=False,
        allow_blank=True,
        # 可选字段不该因为 null 报错：前端清空下拉框时可能传 null。
        allow_null=True,
        help_text="店铺类型：taobao(淘宝)、xiaohongshu(小红书)、weidian(微店)",
        error_messages={
            "invalid_choice": "店铺类型必须是 taobao、xiaohongshu、weidian 之一",
        },
    )
    shop_name = serializers.CharField(
        max_length=200,
        required=False,
        allow_blank=True,
        help_text="店铺名称",
        error_messages={"max_length": "店铺名称不能超过 200 个字符"},
    )
    shop_url = serializers.CharField(
        max_length=SHOP_URL_MAX_LENGTH,
        required=False,
        allow_blank=True,
        allow_null=True,
        help_text="店铺链接，仅允许 http/https",
        error_messages={"max_length": "店铺链接不能超过 500 个字符"},
    )

    class Meta:
        model = Goods
        fields = (
            "id",
            "name",
            "user",
            "ip_id",
            "ip",
            "character_ids",
            "characters",
            "category_id",
            "category",
            "theme_id",
            "theme",
            "location_path",
            "location",
            "merge_strategy",
            "merge_target_id",
            "user_id",
            "main_photo",
            "quantity",
            "price",
            "purchase_date",
            "is_official",
            "shop_platform",
            "shop_name",
            "shop_url",
            "status",
            "notes",
            "created_at",
            "updated_at",
            "additional_photos",
            "order",  # 自定义排序值
        )
        read_only_fields = ("user",)

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        request = self.context.get("request")
        user = getattr(request, "user", None) if request is not None else None
        if user is None or not getattr(user, "id", None):
            return
        if is_admin(user):
            return

        # 私有外键只允许指向当前用户的数据，避免越权关联
        self.fields["theme_id"].queryset = Theme.objects.filter(user=user)
        self.fields["location"].queryset = StorageNode.objects.filter(user=user)

    def validate_shop_platform(self, value):
        return normalize_shop_platform(value)

    def validate_shop_name(self, value):
        return normalize_shop_name(value)

    def validate_shop_url(self, value):
        """店铺链接只允许公开的 HTTP(S) 地址。"""
        return normalize_shop_url(value)

    def validate_user_id(self, value):
        if self.instance is not None:
            raise serializers.ValidationError("创建后不能修改谷子归属用户")
        request = self.context.get("request")
        if not request or not is_admin(request.user):
            raise serializers.ValidationError("仅管理员可指定 user_id")
        if not is_admin(value) and getattr(value, "account_type", None) != "collector":
            raise serializers.ValidationError("谷子只能归属普通吃谷人或管理员")
        return value

    def get_user(self, obj):
        user = getattr(obj, "user", None)
        if not user:
            return None
        return {
            "id": user.id,
            "username": getattr(user, "username", None),
            "account_type": getattr(user, "account_type", None),
        }

    def get_location_path(self, obj):
        if obj.location:
            return obj.location.path_name or obj.location.name
        return None

    def _validate_shop_fields(self, attrs, is_draft):
        """店铺字段的跨字段校验。

        格式与长度由各字段自己的 validate_* 负责；这里只做需要「新旧值合并后
        才能判断」的两件事：

        - 发布态：填了店铺名/链接就必须选店铺类型，且类型与链接不能明显冲突。
        - 草稿：允许只填一半（草稿本就是半成品），但要保证已填的链接能解析，
          这一条已经由 validate_shop_url 覆盖。

        取值时「本次传入值优先，否则回落到实例现值」，保证 PATCH 只改其中一个
        字段时仍能校验组合关系。
        """
        if is_draft:
            return
        # 只有本次请求真的动了店铺字段才做组合校验。否则改个名称/备注都会被
        # 历史上「有店铺名却没有类型」的老数据绊住，用户无法修正其它字段。
        if not _SHOP_FIELDS & attrs.keys():
            return
        instance = self.instance

        def current(field, default):
            if field in attrs:
                return attrs[field]
            if instance is not None:
                return getattr(instance, field, default)
            return default

        shop_platform = current("shop_platform", "") or ""
        shop_name = current("shop_name", "") or ""
        shop_url = current("shop_url", "") or ""

        if shop_info_missing_platform(shop_name, shop_url, shop_platform):
            raise serializers.ValidationError(
                {"shop_platform": "填写了店铺信息后必须选择店铺类型"}
            )
        validate_shop_consistency(shop_platform, shop_url)

    def validate(self, attrs):
        """
        保证创建时必填外键，更新时允许部分字段缺省。
        """
        current_status = getattr(self.instance, "status", None) if self.instance else None
        incoming_status = attrs.get("status", current_status)
        request = self.context.get("request")
        is_draft = _is_draft_status(incoming_status)

        self._validate_shop_fields(attrs, is_draft)

        required_fields = {
            "ip": "ip_id",
            "characters": "character_ids",
            "category": "category_id",
        }

        if self.instance is None:
            missing = [alias for key, alias in required_fields.items() if key not in attrs]
            if is_draft:
                # 模型层约束：ip/category 非空，草稿仅放宽角色要求
                missing = [item for item in missing if item != "character_ids"]
            if missing:
                raise serializers.ValidationError(
                    {field: "创建时必填" for field in missing}
                )
            if not is_draft:
                # 非草稿创建时，角色必填且不能为空
                if "characters" in attrs and not attrs["characters"]:
                    raise serializers.ValidationError(
                        {"character_ids": "至少需要关联一个角色"}
                    )
            elif "characters" in attrs and attrs["characters"] == []:
                # 草稿允许不传角色，但如果显式传空数组，统一为可接受
                return attrs
            return attrs

        # 更新场景：若从草稿发布为非草稿，必须满足正式发布必填
        if not is_draft:
            missing = []
            if "ip" not in attrs and getattr(self.instance, "ip_id", None) is None:
                missing.append("ip_id")
            if (
                "category" not in attrs
                and getattr(self.instance, "category_id", None) is None
            ):
                missing.append("category_id")
            if "characters" in attrs:
                if not attrs["characters"]:
                    raise serializers.ValidationError(
                        {"character_ids": "至少需要关联一个角色"}
                    )
            elif self.instance.characters.count() == 0:
                missing.append("character_ids")
            if missing:
                raise serializers.ValidationError(
                    {field: "发布时必填" for field in missing}
                )
        return attrs

    def create(self, validated_data):
        """创建谷子时自动压缩主图并处理多对多关系"""
        # 移除仅用于视图控制的字段，不写入模型
        validated_data.pop("merge_strategy", None)
        validated_data.pop("merge_target_id", None)
        validated_data.pop("user_id", None)
        # 提取多对多关系数据
        characters = validated_data.pop("characters", [])
        
        # 处理主图压缩
        main_photo = validated_data.get('main_photo')
        if main_photo:
            compressed_image = compress_image(main_photo, max_size_kb=300)
            if compressed_image:
                validated_data['main_photo'] = compressed_image
        
        # 创建谷子实例
        instance = super().create(validated_data)
        
        # 设置多对多关系
        if characters:
            instance.characters.set(characters)
        
        return instance

    def update(self, instance, validated_data):
        """更新谷子时自动压缩主图并处理多对多关系"""
        # 提取多对多关系数据
        characters = validated_data.pop("characters", None)
        
        # 处理主图压缩
        main_photo = validated_data.get('main_photo')
        if main_photo:
            compressed_image = compress_image(main_photo, max_size_kb=300)
            if compressed_image:
                validated_data['main_photo'] = compressed_image
        
        # 更新其他字段
        instance = super().update(instance, validated_data)
        
        # 更新多对多关系（如果提供了）
        if characters is not None:
            instance.characters.set(characters)
        
        return instance


class GoodsMoveSerializer(serializers.Serializer):
    """谷子排序移动请求序列化器"""

    anchor_id = serializers.UUIDField(
        required=True,
        help_text="锚点谷子ID（即要移动到哪个谷子的前面或后面）",
    )
    position = serializers.ChoiceField(
        choices=["before", "after"],
        required=True,
        help_text="移动位置：before(之前) / after(之后)",
    )


class GoodsImageClassifyRequestSerializer(serializers.Serializer):
    """图片分类请求序列化器"""

    image = ImageUploadField(required=True)

    def validate_image(self, value):
        max_size = 10 * 1024 * 1024
        if value.size > max_size:
            raise serializers.ValidationError(f"图片大小不能超过 {max_size // 1024 // 1024}MB")
        return value


class GoodsImageClassifyResponseSerializer(serializers.Serializer):
    """图片分类响应序列化器"""

    shape_type = serializers.ChoiceField(
        choices=["round", "square", "rectangle", "unknown"],
        allow_null=True,
    )
    confidence = serializers.FloatField()
    suggestions = serializers.ListField(child=serializers.DictField())
    detail = serializers.CharField(required=False)


class GoodsImageMatchRequestSerializer(serializers.Serializer):
    """谷子主图视觉匹配请求。"""

    image = ImageUploadField(required=True)

    def validate_image(self, value):
        max_size = 10 * 1024 * 1024
        if value.size > max_size:
            raise serializers.ValidationError("图片大小不能超过 10MB")
        return value


class GoodsImageMatchCandidateSerializer(serializers.Serializer):
    goods = GoodsListSerializer(read_only=True)
    score = serializers.FloatField()
    confidence = serializers.ChoiceField(choices=["high", "medium", "low"])


class GoodsImageMatchFeedbackSerializer(serializers.Serializer):
    attempt_id = serializers.UUIDField(required=True)
    outcome = serializers.ChoiceField(choices=["confirmed", "rejected"])
    goods_id = serializers.UUIDField(required=False)

    def validate(self, attrs):
        if attrs["outcome"] == "confirmed" and not attrs.get("goods_id"):
            raise serializers.ValidationError(
                {"goods_id": "确认命中时必须提供 goods_id"}
            )
        return attrs
