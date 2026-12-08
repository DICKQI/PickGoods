"""后台谷子列表/导出的店铺字段接线。

后台此前完全看不到店铺三字段（列表无列、无法筛选、导出没有列），
导致运营无法按店铺维度检索。这里把这条链路一次性补齐。
"""
from django.test import TestCase

from apps.goods.models import Category, Character, Goods, IP
from apps.users.models import Role, User


class AdminGoodsShopFieldsTestCase(TestCase):
    def setUp(self):
        self.admin_role, _ = Role.objects.get_or_create(name="Admin")
        self.user_role, _ = Role.objects.get_or_create(name="User")
        self.admin = User.objects.create(
            username="admin_shop", password="x", role=self.admin_role, is_active=True
        )
        self.owner = User.objects.create(username="owner_shop", password="x", role=self.user_role)
        self.ip = IP.objects.create(name="后台店铺IP", subject_type=4)
        self.category = Category.objects.create(name="后台店铺品类")
        self.character = Character.objects.create(ip=self.ip, name="后台角色", gender="female")
        self.goods = Goods.objects.create(
            user=self.owner,
            name="后台店铺谷子",
            ip=self.ip,
            category=self.category,
            shop_platform="taobao",
            shop_name="后台店铺",
            shop_url="https://shop.taobao.com/admin",
        )
        self.goods.characters.add(self.character)

    def _admin_client(self):
        from rest_framework.test import APIClient

        client = APIClient()
        client.force_authenticate(user=self.admin)
        return client

    def test_admin_list_exposes_shop_fields(self):
        response = self._admin_client().get("/api/admin/goods/")

        self.assertEqual(response.status_code, 200)
        payload = response.json()
        items = payload.get("results", payload)
        row = next(item for item in items if item["id"] == str(self.goods.id))
        self.assertEqual(row["shop_platform"], "taobao")
        self.assertEqual(row["shop_name"], "后台店铺")
        self.assertEqual(row["shop_url"], "https://shop.taobao.com/admin")

    def test_admin_can_filter_by_shop_platform(self):
        other = Goods.objects.create(
            user=self.owner,
            name="微店谷子",
            ip=self.ip,
            category=self.category,
            shop_platform="weidian",
        )
        other.characters.add(self.character)

        response = self._admin_client().get("/api/admin/goods/", {"shop_platform": "taobao"})

        self.assertEqual(response.status_code, 200)
        payload = response.json()
        items = payload.get("results", payload)
        ids = {item["id"] for item in items}
        self.assertIn(str(self.goods.id), ids)
        self.assertNotIn(str(other.id), ids)

    def test_admin_can_search_by_shop_name(self):
        response = self._admin_client().get("/api/admin/goods/", {"search": "后台店铺"})

        self.assertEqual(response.status_code, 200)
        payload = response.json()
        items = payload.get("results", payload)
        self.assertTrue(items)

    def test_export_includes_shop_columns(self):
        response = self._admin_client().get("/api/admin/exports/goods/")

        self.assertEqual(response.status_code, 200)
        body = b"".join(response.streaming_content).decode("utf-8-sig")
        self.assertIn("店铺类型", body)
        self.assertIn("店铺名称", body)
        self.assertIn("店铺链接", body)
        self.assertIn("淘宝", body)
        self.assertIn("后台店铺", body)
