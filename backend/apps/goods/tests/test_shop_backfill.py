"""存量数据回填的测试：命令 + 纯函数分层验证。

关键断言：

- 干跑不写库；
- `--apply` 后 `shop_name` 正确、`notes` 默认保留；
- `--strip-notes` 才会删掉谷子备注里的店铺行；
- 模板备注 / 主题描述清洗后其余行顺序不变；
- 清洗后为空的记录不被写成空串（避免把用户描述抹掉）。
"""
import json
from io import StringIO
from pathlib import Path
from tempfile import TemporaryDirectory

from django.core.management import call_command
from django.test import TestCase

from apps.goods.models import Category, Goods, IP, Theme, ThemeTemplate
from apps.goods.shop import extract_legacy_shop_name, strip_legacy_shop_lines
from apps.goods.shop_backfill import (
    apply_goods_backfill,
    collect_goods_updates,
    collect_note_cleanups,
)
from apps.users.models import Role, User


LEGACY_NOTES = "店铺：叠纸心意旗舰店 天猫\n工艺：烫金\n画师：太太"
CLEAN_NOTES = "工艺：烫金\n画师：太太"


class ShopBackfillHelperTestCase(TestCase):
    """纯函数层：不跑命令，直接验证抽取与清洗。"""

    def setUp(self):
        self.role, _ = Role.objects.get_or_create(name="User")
        self.user = User.objects.create(username="bf_user", password="x", role=self.role)
        self.ip = IP.objects.create(name="回填IP", subject_type=4)
        self.category = Category.objects.create(name="回填品类")

    def _goods(self, notes, shop_name=""):
        return Goods.objects.create(
            user=self.user,
            name="回填谷子",
            ip=self.ip,
            category=self.category,
            notes=notes,
            shop_name=shop_name,
        )

    def test_extract_and_strip_are_consistent(self):
        self.assertEqual(extract_legacy_shop_name(LEGACY_NOTES), "叠纸心意旗舰店 天猫")
        self.assertEqual(strip_legacy_shop_lines(LEGACY_NOTES), CLEAN_NOTES)

    def test_collect_only_picks_goods_without_shop_name(self):
        self._goods(LEGACY_NOTES)
        self._goods(LEGACY_NOTES, shop_name="已有店铺名")
        self._goods(CLEAN_NOTES)

        updates = collect_goods_updates(Goods)

        self.assertEqual(len(updates), 1)
        self.assertEqual(updates[0][1], "叠纸心意旗舰店 天猫")

    def test_apply_writes_shop_name_and_keeps_notes_by_default(self):
        goods = self._goods(LEGACY_NOTES)
        updates = collect_goods_updates(Goods)

        changed = apply_goods_backfill(Goods, updates, strip_notes=False)

        self.assertEqual(changed, 1)
        goods.refresh_from_db()
        self.assertEqual(goods.shop_name, "叠纸心意旗舰店 天猫")
        self.assertEqual(goods.notes, LEGACY_NOTES)

    def test_apply_can_strip_notes_when_requested(self):
        goods = self._goods(LEGACY_NOTES)
        updates = collect_goods_updates(Goods)

        apply_goods_backfill(Goods, updates, strip_notes=True)

        goods.refresh_from_db()
        self.assertEqual(goods.shop_name, "叠纸心意旗舰店 天猫")
        self.assertEqual(goods.notes, CLEAN_NOTES)

    def test_collect_note_cleanups_skips_rows_that_would_become_empty(self):
        self._goods("店铺：只有店铺行")
        self._goods(LEGACY_NOTES)

        updates = collect_note_cleanups(Goods, field="notes")

        self.assertEqual(len(updates), 1)
        self.assertEqual(updates[0][2], CLEAN_NOTES)


class BackfillCommandTestCase(TestCase):
    """命令层：dry-run 与 --apply 的可观察差异。"""

    def setUp(self):
        self.role, _ = Role.objects.get_or_create(name="User")
        self.user = User.objects.create(username="bf_cmd_user", password="x", role=self.role)
        self.ip = IP.objects.create(name="命令IP", subject_type=4)
        self.category = Category.objects.create(name="命令品类")
        self.goods = Goods.objects.create(
            user=self.user,
            name="命令谷子",
            ip=self.ip,
            category=self.category,
            notes=LEGACY_NOTES,
        )
        self.theme = Theme.objects.create(
            user=self.user,
            name="命令主题",
            description=LEGACY_NOTES,
        )
        self.template = ThemeTemplate.objects.create(
            theme=self.theme,
            user=self.user,
            ip=self.ip,
            is_official=True,
            notes=LEGACY_NOTES,
        )

    def test_dry_run_does_not_write(self):
        out = StringIO()
        call_command("backfill_goods_shop_fields", "--no-archive", stdout=out)

        self.assertIn("干跑", out.getvalue())
        self.goods.refresh_from_db()
        self.theme.refresh_from_db()
        self.template.refresh_from_db()
        self.assertEqual(self.goods.shop_name, "")
        self.assertEqual(self.goods.notes, LEGACY_NOTES)
        self.assertEqual(self.theme.description, LEGACY_NOTES)
        self.assertEqual(self.template.notes, LEGACY_NOTES)

    def test_apply_backfills_goods_and_cleans_templates_and_themes(self):
        out = StringIO()
        call_command("backfill_goods_shop_fields", "--apply", "--no-archive", stdout=out)

        self.goods.refresh_from_db()
        self.theme.refresh_from_db()
        self.template.refresh_from_db()

        self.assertEqual(self.goods.shop_name, "叠纸心意旗舰店 天猫")
        # 谷子备注是用户正文，默认不动
        self.assertEqual(self.goods.notes, LEGACY_NOTES)
        # 模板备注与主题描述是机器生成的默认值，清洗掉店铺行
        self.assertEqual(self.template.notes, CLEAN_NOTES)
        self.assertEqual(self.theme.description, CLEAN_NOTES)

    def test_apply_is_idempotent(self):
        call_command("backfill_goods_shop_fields", "--apply", "--no-archive", stdout=StringIO())
        out = StringIO()
        call_command("backfill_goods_shop_fields", "--apply", "--no-archive", stdout=out)

        # 第二次运行应扫不到任何待更新记录
        self.assertIn("Goods.shop_name: 0 条", out.getvalue())
        self.assertIn("ThemeTemplate.notes: 0 条", out.getvalue())
        self.assertIn("Theme.description: 0 条", out.getvalue())

    def test_archive_records_before_and_after(self):
        with TemporaryDirectory() as tmp:
            archive_dir = Path(tmp)
            from apps.goods.management.commands import backfill_goods_shop_fields as module

            original = module.LOG_DIR
            module.LOG_DIR = archive_dir
            try:
                call_command("backfill_goods_shop_fields", "--apply", stdout=StringIO())
            finally:
                module.LOG_DIR = original

            files = list(archive_dir.glob("backfill_shop_*.json"))
            self.assertEqual(len(files), 1)
            payload = json.loads(files[0].read_text(encoding="utf-8"))
            self.assertEqual(len(payload["goods"]), 1)
            self.assertEqual(payload["goods"][0]["shop_name"], "叠纸心意旗舰店 天猫")
            self.assertEqual(payload["themes"][0]["description_after"], CLEAN_NOTES)
