"""数据迁移：把历史「店铺：」行回填到谷子店铺字段。

背景见 `apps.goods.shop_backfill`。要点：

- **正向不可逆**（原文被改写），`reverse_code=noop`。
- 回滚依赖 `backend/db.sqlite3.bak.*` 备份，或 `backfill_goods_shop_fields`
  命令产出的 JSON 存档。
- 这里只做「显然安全」的部分：Goods 只填 `shop_name`（不动 notes），
  模板备注与主题描述删除机器生成的 `店铺：` 整行。
"""
from django.db import migrations

from apps.goods.shop_backfill import run_full_backfill


def backfill_shop_fields(apps, schema_editor):
    Goods = apps.get_model("goods", "Goods")
    ThemeTemplate = apps.get_model("goods", "ThemeTemplate")
    Theme = apps.get_model("goods", "Theme")
    run_full_backfill(Goods, ThemeTemplate, Theme, strip_notes=False)


class Migration(migrations.Migration):

    dependencies = [
        ("goods", "0056_theme_template_slimdown"),
    ]

    operations = [
        migrations.RunPython(backfill_shop_fields, migrations.RunPython.noop),
    ]
