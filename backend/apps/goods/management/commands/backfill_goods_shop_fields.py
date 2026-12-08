"""回填谷子的店铺字段（`shop_name` / `shop_platform` / `shop_url`）。

背景：店铺信息过去写在备注（Goods.notes）与主题描述里，形如 `店铺：叠纸心意旗舰店 天猫`。
`baac64d` 把它拆成了独立字段，但没有迁移存量数据，于是老谷子的详情页会出现
「店铺字段为空 + 备注里还有店铺行」的分裂状态。

本命令把备注里的店铺名抽到 `shop_name`，并（默认）清洗主题模板备注与主题描述
里那行机器生成的 `店铺：`。**默认不动 Goods.notes**：那是用户逐条录入的正文，
是否删除必须由人显式决定（`--strip-notes`）。

用法::

    # 干跑（默认），只打印计划，不写库
    python manage.py backfill_goods_shop_fields

    # 真正执行
    python manage.py backfill_goods_shop_fields --apply

    # 连谷子备注里的店铺行一起删掉（谨慎）
    python manage.py backfill_goods_shop_fields --apply --strip-notes

每次运行都会在 `backend/logs/` 下写一份 JSON 存档（含每条记录的 before/after），
作为回滚依据。
"""
from __future__ import annotations

import json
from datetime import datetime

from django.conf import settings
from django.core.management.base import BaseCommand
from django.db import transaction

from apps.goods.models import Goods, Theme, ThemeTemplate
from apps.goods.shop_backfill import (
    apply_goods_backfill,
    apply_note_cleanup,
    collect_goods_updates,
    collect_note_cleanups,
)

# 存档放在后端根目录的 logs/ 下（与 gunicorn 日志同级）。
# 不要用 Path(__file__).parents[N] 推算：层级一改就静默写到 apps/ 里面。
LOG_DIR = settings.BASE_DIR / "logs"


class Command(BaseCommand):
    help = "把备注里的历史「店铺：」抽取到谷子店铺字段，并清洗模板/主题里的该行"

    def add_arguments(self, parser):
        parser.add_argument(
            "--apply",
            action="store_true",
            help="真正写库；不加时只做干跑",
        )
        parser.add_argument(
            "--strip-notes",
            action="store_true",
            help="同时从 Goods.notes 删除「店铺：」整行（默认保留用户正文）",
        )
        parser.add_argument(
            "--limit",
            type=int,
            default=0,
            help="只处理前 N 条，便于抽样调试（0 表示不限）",
        )
        parser.add_argument(
            "--no-archive",
            action="store_true",
            help="不写 JSON 存档（默认写，用于回滚）",
        )

    def handle(self, *args, **options):
        apply_changes = bool(options["apply"])
        strip_notes = bool(options["strip_notes"])
        limit = int(options["limit"] or 0)
        write_archive = not options["no_archive"]

        self.stdout.write(self.style.MIGRATE_HEADING("扫描中…"))

        goods_updates = collect_goods_updates(Goods)
        template_updates = collect_note_cleanups(ThemeTemplate, field="notes")
        theme_updates = collect_note_cleanups(Theme, field="description")

        if limit:
            goods_updates = goods_updates[:limit]
            template_updates = template_updates[:limit]
            theme_updates = theme_updates[:limit]

        self._report("Goods.shop_name", goods_updates, "notes")
        self._report("ThemeTemplate.notes", template_updates, "notes")
        self._report("Theme.description", theme_updates, "description")

        total = len(goods_updates) + len(template_updates) + len(theme_updates)
        if not apply_changes:
            self.stdout.write("")
            self.stdout.write(
                self.style.WARNING(
                    f"干跑结束：共 {total} 条待更新，未写库。加 --apply 真正执行。"
                )
            )
            if strip_notes and goods_updates:
                self.stdout.write(
                    self.style.WARNING(
                        "  注意：--strip-notes 已开启，执行时会删除 Goods.notes 里的店铺行。"
                    )
                )
            return

        with transaction.atomic():
            goods_changed = apply_goods_backfill(Goods, goods_updates, strip_notes=strip_notes)
            template_changed = apply_note_cleanup(ThemeTemplate, template_updates, field="notes")
            theme_changed = apply_note_cleanup(Theme, theme_updates, field="description")

        self.stdout.write("")
        self.stdout.write(
            self.style.SUCCESS(
                f"完成：Goods {goods_changed} 条，ThemeTemplate {template_changed} 条，"
                f"Theme {theme_changed} 条。"
            )
        )

        if write_archive:
            self._write_archive(goods_updates, template_updates, theme_updates, strip_notes)

    def _report(self, label, updates, field):
        self.stdout.write(f"  {label}: {len(updates)} 条")
        for item in updates[:5]:
            pk = item[0]
            before = item[1] if field in ("notes", "description") else item[2]
            after = item[1] if label == "Goods.shop_name" else item[2]
            self.stdout.write(f"    - {pk}: {str(before)[:40]!r} → {str(after)[:40]!r}")
        if len(updates) > 5:
            self.stdout.write(f"    … 另有 {len(updates) - 5} 条")

    def _write_archive(self, goods_updates, template_updates, theme_updates, strip_notes):
        LOG_DIR.mkdir(parents=True, exist_ok=True)
        stamp = datetime.now().strftime("%Y%m%d_%H%M%S")
        path = LOG_DIR / f"backfill_shop_{stamp}.json"
        payload = {
            "generated_at": datetime.now().isoformat(),
            "strip_notes": strip_notes,
            "goods": [
                {"id": str(pk), "shop_name": shop_name, "notes_before": notes}
                for pk, shop_name, notes in goods_updates
            ],
            "theme_templates": [
                {"id": pk, "notes_before": before, "notes_after": after}
                for pk, before, after in template_updates
            ],
            "themes": [
                {"id": pk, "description_before": before, "description_after": after}
                for pk, before, after in theme_updates
            ],
        }
        path.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
        self.stdout.write(f"存档已写入: {path}")
