"""
谷子店铺字段的权威规则。

这里只放纯函数与常量，**不导入模型、不导入 DRF 以外的东西**，因为下面三处要共用
同一套规则：

- `apps.goods.serializers.goods.GoodsDetailSerializer`（前台写入）
- `apps.users.club_serializers.ClubImportSerializer`（社团导入写入）
- 回填管理命令与数据迁移（只能依赖纯文本处理）

把规则放进 serializers 会让管理命令和 migration 反向依赖 DRF 运行时，因此单列模块。
"""
import re
from urllib.parse import urlparse

from rest_framework import serializers

#: 店铺类型取值（与 Goods.shop_platform 的 choices 保持一致）
SHOP_PLATFORMS = ("taobao", "xiaohongshu", "weidian")

SHOP_PLATFORM_LABELS = {
    "taobao": "淘宝",
    "xiaohongshu": "小红书",
    "weidian": "微店",
}

#: 用于「平台与链接是否明显冲突」的判定。只登记可确认归属的注册域后缀，
#: 不做域名白名单强校验——商家自建域名与短链变体必须放行。
SHOP_PLATFORM_DOMAINS = {
    "taobao": ("taobao.com", "tmall.com", "tb.cn"),
    "xiaohongshu": ("xiaohongshu.com", "xhslink.com"),
    "weidian": ("weidian.com", "koudai.com"),
}

SHOP_URL_MAX_LENGTH = 500

#: 备注/描述里历史上用「店铺：xxx」记录店铺的那一行
LEGACY_SHOP_LINE_RE = re.compile(r"^s*店铺s*[：:]s*(.*)$")

_SHOP_INFO_REQUIRED_MESSAGE = "填写了店铺信息后必须选择店铺类型"


def normalize_shop_platform(value):
    """把店铺类型规整为三选一或空串。

    `None` 视为「没填」，与空串等价：DRF 自动生成的 ChoiceField 会对 `None`
    报 "This field may not be null."，这对可选字段是不合理的严格。
    """
    if value is None:
        return ""
    text = str(value).strip()
    if not text:
        return ""
    if text not in SHOP_PLATFORMS:
        raise serializers.ValidationError(
            "店铺类型必须是 " + "、".join(SHOP_PLATFORMS) + " 之一"
        )
    return text


def normalize_shop_name(value):
    """店铺名称：去首尾空白，空值归一为 `""`。"""
    if value is None:
        return ""
    return str(value).strip()


def normalize_shop_url(value):
    """店铺链接：只允许公开的 HTTP(S) 地址，空值归一为 `None`。

    注意不要依赖 DRF 的 `URLField`：它用的是 Django `URLValidator`，会在自定义
    校验之前就抛出英文 "Enter a valid URL."，前端拿到的是不可读的字段错误。
    这里手写校验，保证错误文案可控。
    """
    if value is None:
        return None
    url = str(value).strip()
    if not url:
        return None
    if len(url) > SHOP_URL_MAX_LENGTH:
        raise serializers.ValidationError(
            f"店铺链接不能超过 {SHOP_URL_MAX_LENGTH} 个字符"
        )
    if any(char.isspace() for char in url):
        raise serializers.ValidationError("店铺链接不能包含空格")
    parsed = urlparse(url)
    if parsed.scheme.lower() not in {"http", "https"} or not parsed.netloc:
        raise serializers.ValidationError("店铺链接必须是 http 或 https URL")
    return url


def match_shop_platform_from_url(url):
    """按注册域后缀推断链接属于哪个平台；无法判断时返回 `None`。"""
    if not url:
        return None
    try:
        hostname = (urlparse(str(url).strip()).hostname or "").lower()
    except ValueError:
        return None
    if not hostname:
        return None
    for platform, domains in SHOP_PLATFORM_DOMAINS.items():
        for domain in domains:
            if hostname == domain or hostname.endswith("." + domain):
                return platform
    return None


def validate_shop_consistency(platform, url):
    """校验店铺类型与链接是否明显冲突。

    只拦「链接明确指向另一个已知平台」的情况。链接无法识别归属时一律放行，
    否则商家自建域名、短链变体、平台活动域名都会被误伤。
    """
    if not platform or not url:
        return
    url_platform = match_shop_platform_from_url(url)
    if url_platform and url_platform != platform:
        raise serializers.ValidationError(
            {
                "shop_url": (
                    f"链接看起来属于{SHOP_PLATFORM_LABELS[url_platform]}，"
                    f"与所选店铺类型（{SHOP_PLATFORM_LABELS.get(platform, platform)}）不一致"
                )
            }
        )


def extract_legacy_shop_name(text):
    """从备注/描述里取出历史「店铺：xxx」那一行的值；没有则返回空串。"""
    if not text:
        return ""
    for line in str(text).splitlines():
        matched = LEGACY_SHOP_LINE_RE.match(line)
        if matched:
            return matched.group(1).strip()
    return ""


def strip_legacy_shop_lines(text):
    """删除所有历史「店铺：」整行，保留其余行及其原始顺序。

    回填时用它清洗模板备注与主题描述；**不要**用它处理用户逐条录入的谷子备注，
    那段正文归用户所有（回填命令默认不动 Goods.notes）。
    """
    if not text:
        return text
    kept = [
        line
        for line in str(text).splitlines()
        if not LEGACY_SHOP_LINE_RE.match(line)
    ]
    return "\n".join(kept)


def shop_info_missing_platform(shop_name, shop_url, platform):
    """发布态校验：填了店铺名/链接却没选店铺类型。"""
    return bool((shop_name or "").strip() or (shop_url or "").strip()) and not platform


__all__ = [
    "LEGACY_SHOP_LINE_RE",
    "SHOP_PLATFORMS",
    "SHOP_PLATFORM_DOMAINS",
    "SHOP_PLATFORM_LABELS",
    "SHOP_URL_MAX_LENGTH",
    "extract_legacy_shop_name",
    "match_shop_platform_from_url",
    "normalize_shop_name",
    "normalize_shop_platform",
    "normalize_shop_url",
    "shop_info_missing_platform",
    "strip_legacy_shop_lines",
    "validate_shop_consistency",
]
