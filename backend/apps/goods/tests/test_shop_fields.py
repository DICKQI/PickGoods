"""店铺字段的校验规则与前后端一致性约定。

这里守两件事：

1. `apps.goods.shop` 里的纯函数行为（URL 归一、平台推断、历史备注清洗）。
2. `GoodsDetailSerializer` 对店铺字段的跨字段校验，尤其是「发布态才要求平台」
   与「草稿都校验链接格式」这条与前端一致的边界。
"""
from django.test import TestCase
from rest_framework import status
from rest_framework.test import APIClient

from apps.goods.models import Category, Character, Goods, IP, Theme, ThemeTemplate
from apps.goods.shop import (
    SHOP_URL_MAX_LENGTH,
    extract_legacy_shop_name,
    match_shop_platform_from_url,
    normalize_shop_name,
    normalize_shop_platform,
    normalize_shop_url,
    strip_legacy_shop_lines,
)
from apps.users.models import Role, User


class ShopHelperTestCase(TestCase):
    """纯函数层：不碰数据库，只锁规则。"""

    def test_normalize_shop_url_accepts_only_public_http_urls(self):
        self.assertIsNone(normalize_shop_url(None))
        self.assertIsNone(normalize_shop_url(""))
        self.assertIsNone(normalize_shop_url("   "))
        self.assertEqual(
            normalize_shop_url("  https://shop.taobao.com/x  "),
            "https://shop.taobao.com/x",
        )
        self.assertEqual(normalize_shop_url("HTTP://weidian.com/x"), "HTTP://weidian.com/x")

        for bad in (
            "javascript:alert(1)",
            "ftp://shop.example.com/item",
            "//evil.com/x",
            "shop.taobao.com/x",
            "https://",
            "https://shop.taobao.com/a b",
        ):
            with self.subTest(url=bad):
                with self.assertRaises(Exception):
                    normalize_shop_url(bad)

    def test_normalize_shop_url_rejects_overlong_value(self):
        too_long = "https://a.com/" + "a" * SHOP_URL_MAX_LENGTH
        with self.assertRaises(Exception) as ctx:
            normalize_shop_url(too_long)
        self.assertIn(str(SHOP_URL_MAX_LENGTH), str(ctx.exception))

    def test_normalize_shop_platform_treats_null_as_blank(self):
        self.assertEqual(normalize_shop_platform(None), "")
        self.assertEqual(normalize_shop_platform(""), "")
        self.assertEqual(normalize_shop_platform("  "), "")
        for value in ("taobao", "xiaohongshu", "weidian"):
            self.assertEqual(normalize_shop_platform(value), value)
        for bad in ("TAOBAO", "淘宝", "pdd"):
            with self.subTest(value=bad):
                with self.assertRaises(Exception):
                    normalize_shop_platform(bad)

    def test_normalize_shop_name_strips_whitespace(self):
        self.assertEqual(normalize_shop_name(None), "")
        self.assertEqual(normalize_shop_name(" 十二月谷子店 "), "十二月谷子店")

    def test_match_shop_platform_from_url(self):
        cases = {
            "https://shop.taobao.com/x": "taobao",
            "https://shop123.taobao.com/": "taobao",
            "https://detail.tmall.com/x": "taobao",
            "https://m.tb.cn/abc": "taobao",
            "https://www.xiaohongshu.com/user/profile/x": "xiaohongshu",
            "https://xhslink.com/abc": "xiaohongshu",
            "https://weidian.com/item/1": "weidian",
            "https://koudai.com/item/1": "weidian",
            "https://shop.example.com/x": None,
            "https://nottaobao.com.evil.example/x": None,
            "": None,
            None: None,
            "not a url": None,
        }
        for url, expected in cases.items():
            with self.subTest(url=url):
                self.assertEqual(match_shop_platform_from_url(url), expected)

    def test_extract_legacy_shop_name(self):
        self.assertEqual(
            extract_legacy_shop_name("店铺：叠纸心意旗舰店 天猫\n工艺：烫金"),
            "叠纸心意旗舰店 天猫",
        )
        self.assertEqual(extract_legacy_shop_name("店铺: A店"), "A店")
        self.assertEqual(extract_legacy_shop_name("工艺：烫金"), "")
        self.assertEqual(extract_legacy_shop_name(""), "")
        self.assertEqual(extract_legacy_shop_name(None), "")

    def test_strip_legacy_shop_lines_keeps_other_lines_in_order(self):
        text = "店铺：A店\n工艺：烫金\n画师：太太"
        self.assertEqual(strip_legacy_shop_lines(text), "工艺：烫金\n画师：太太")
        self.assertEqual(strip_legacy_shop_lines("工艺：X"), "工艺：X")
        self.assertEqual(strip_legacy_shop_lines("店铺：A\n店铺: B"), "")
        self.assertEqual(strip_legacy_shop_lines(""), "")
        self.assertIsNone(strip_legacy_shop_lines(None))
        # 半角冒号同样清洗
        self.assertEqual(strip_legacy_shop_lines("店铺: A\n工艺：X"), "工艺：X")


class ThemeTemplatePayloadCleanupTestCase(TestCase):
    """读时清洗：老模板的「店铺：」行不会回流到新谷子备注。"""

    def setUp(self):
        self.role, _ = Role.objects.get_or_create(name="User")
        self.user = User.objects.create(username="tpl_clean", password="x", role=self.role)
        self.ip = IP.objects.create(name="清洗IP", subject_type=4)
        self.theme = Theme.objects.create(user=self.user, name="清洗主题")
        self.client = APIClient()
        self.client.force_authenticate(user=self.user)

    def test_template_notes_are_cleaned_on_read(self):
        ThemeTemplate.objects.create(
            theme=self.theme,
            user=self.user,
            ip=self.ip,
            is_official=True,
            notes="店铺：叠纸心意旗舰店 天猫\n工艺：烫金\n画师：太太",
        )

        response = self.client.get(f"/api/themes/{self.theme.id}/template/")

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        notes = response.json()["template"]["notes"]
        self.assertNotIn("店铺：", notes)
        self.assertEqual(notes, "工艺：烫金\n画师：太太")

    def test_template_without_legacy_line_is_unchanged(self):
        ThemeTemplate.objects.create(
            theme=self.theme,
            user=self.user,
            ip=self.ip,
            is_official=False,
            notes="工艺：镭射\n画师：太太",
        )

        response = self.client.get(f"/api/themes/{self.theme.id}/template/")

        self.assertEqual(response.json()["template"]["notes"], "工艺：镭射\n画师：太太")


class GoodsShopFieldAPITestCase(TestCase):
    """接口层：前端能填的东西后端必须接受，反之必须给出可读的中文错误。"""

    def setUp(self):
        self.role, _ = Role.objects.get_or_create(name="User")
        self.user = User.objects.create(
            username="shop_user", password="testpass123", role=self.role
        )
        self.client = APIClient()
        self.client.force_authenticate(user=self.user)
        self.ip = IP.objects.create(name="店铺测试IP", subject_type=4)
        self.category = Category.objects.create(name="店铺测试品类")
        self.character = Character.objects.create(
            ip=self.ip, name="店铺测试角色", gender="female"
        )

    def _create(self, **extra):
        payload = {
            "name": "带店铺的谷子",
            "ip_id": self.ip.id,
            "category_id": self.category.id,
            "character_ids": [self.character.id],
        }
        payload.update(extra)
        return self.client.post("/api/goods/", payload, format="json")

    def test_frontend_accepted_urls_are_accepted_by_backend(self):
        """与前端 `isValidShopUrl` 的 parity 矩阵。

        前端放行的输入，后端必须同样放行，否则用户会「填得进去、存不下来」。
        """
        accepted = [
            "https://shop.taobao.com/example",
            "http://weidian.com/item/1",
            "http://localhost:8080/x",
            "http://127.0.0.1/x",
            "http://192.168.1.10/shop",
            "https://www.xiaohongshu.com/user/profile/abc",
            "https://例子.测试/路径",
            "https://shop.taobao.com/x?q=1#f",
        ]
        for url in accepted:
            with self.subTest(url=url):
                # 平台未知的链接用 taobao 兜底：一致性校验只拦「明确属于别的平台」
                response = self._create(
                    name="一致性 " + url,
                    shop_platform=match_shop_platform_from_url(url) or "taobao",
                    shop_url=url,
                )
                self.assertEqual(
                    response.status_code,
                    status.HTTP_201_CREATED,
                    msg=getattr(response, "data", response.content),
                )

    def test_frontend_rejected_urls_are_rejected_with_readable_error(self):
        rejected = ["javascript:alert(1)", "ftp://shop.example.com/item", "not-a-url"]
        for url in rejected:
            with self.subTest(url=url):
                response = self._create(name="非法 " + url, shop_platform="taobao", shop_url=url)
                self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
                self.assertIn("shop_url", response.json())
                message = str(response.json()["shop_url"])
                # 不能是 DRF 默认的英文提示
                self.assertNotIn("Enter a valid URL", message)

    def test_blank_shop_url_is_stored_as_null(self):
        response = self._create(name="空链接", shop_platform="", shop_url="   ")

        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        self.assertIsNone(response.json()["shop_url"])

    def test_null_shop_platform_is_accepted_as_blank(self):
        response = self._create(name="null平台", shop_platform=None)

        self.assertEqual(
            response.status_code,
            status.HTTP_201_CREATED,
            msg=getattr(response, "data", response.content),
        )
        self.assertEqual(response.json()["shop_platform"], "")

    def test_rejects_platform_and_url_mismatch(self):
        response = self._create(
            name="错配",
            shop_platform="taobao",
            shop_url="https://weidian.com/item/1",
        )

        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("shop_url", response.json())
        self.assertIn("微店", str(response.json()["shop_url"]))

    def test_unknown_host_does_not_trigger_mismatch(self):
        response = self._create(
            name="自建域名",
            shop_platform="taobao",
            shop_url="https://merchant.example.com/shop/1",
        )

        self.assertEqual(
            response.status_code,
            status.HTTP_201_CREATED,
            msg=getattr(response, "data", response.content),
        )

    def test_publish_requires_platform_when_shop_info_given(self):
        response = self._create(name="只填名字", shop_name="只有名字")

        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("shop_platform", response.json())

    def test_draft_allows_shop_info_without_platform(self):
        response = self._create(name="草稿", status="draft", shop_name="只有名字")

        self.assertEqual(
            response.status_code,
            status.HTTP_201_CREATED,
            msg=getattr(response, "data", response.content),
        )
        self.assertEqual(response.json()["shop_name"], "只有名字")
        self.assertEqual(response.json()["shop_platform"], "")

    def test_draft_still_validates_url_format(self):
        response = self._create(name="草稿坏链接", status="draft", shop_url="javascript:alert(1)")

        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("shop_url", response.json())

    def test_partial_update_validates_combined_shop_state(self):
        goods = Goods.objects.create(
            user=self.user,
            name="已有店铺",
            ip=self.ip,
            category=self.category,
            shop_platform="taobao",
        )
        goods.characters.add(self.character)

        response = self.client.patch(
            f"/api/goods/{goods.id}/",
            {"shop_url": "https://weidian.com/item/1"},
            format="json",
        )

        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("shop_url", response.json())

    def test_unrelated_update_is_not_blocked_by_legacy_shop_state(self):
        """历史数据可能「有店铺名、没类型」，不能因此挡住改名称。"""
        goods = Goods.objects.create(
            user=self.user,
            name="老数据",
            ip=self.ip,
            category=self.category,
        )
        goods.characters.add(self.character)
        Goods.objects.filter(pk=goods.pk).update(shop_name="历史店铺名")

        response = self.client.patch(
            f"/api/goods/{goods.id}/",
            {"name": "改名后"},
            format="json",
        )

        self.assertEqual(
            response.status_code,
            status.HTTP_200_OK,
            msg=getattr(response, "data", response.content),
        )
