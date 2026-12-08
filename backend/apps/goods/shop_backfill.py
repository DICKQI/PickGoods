"""店铺字段的存量数据回填。

回填逻辑被两处共用，所以必须写成「接受模型类作为参数」的形式：

- `manage.py backfill_goods_shop_fields`（可 dry-run、可审计、可回滚）
- 数据迁移 `0057_backfill_shop_fields`（部署时自动执行）

迁移里拿到的是历史模型（`apps.get_model(...)`），不是当前模型实例，因此这里
只使用最基础的管理器 API（`filter` / `values_list` / `update` / `iterator`）。
"""
from .shop import extract_legacy_shop_name, strip_legacy_shop_lines

#: 分批大小：SQLite 下单批不宜过大，500 是经验值（与其它回填命令一致）
BATCH_SIZE = 500

#: Goods 备注里出现这个片段才认为可能有历史店铺行
LEGACY_SHOP_TOKEN = "店铺"


def _iter_batches(queryset, pk_field="pk"):
    """按主键游标分批遍历，避免一次性把大表读进内存。

    `iterator(chunk_size=...)` 只是服务端游标，某些数据库驱动仍会一次性取回；
    这里显式用「主键 > 上一批末尾」分页，内存占用与表大小无关。
    """
    last_pk = None
    while True:
        batch = queryset.order_by(pk_field)
        if last_pk is not None:
            batch = batch.filter(**{f"{pk_field}__gt": last_pk})
        rows = list(batch[:BATCH_SIZE])
        if not rows:
            return
        yield rows
        last_pk = getattr(rows[-1], pk_field)


def collect_goods_updates(Goods):
    """挑出「备注里有店铺行、但新字段还空着」的谷子。

    返回 `[(pk, shop_name, before_notes), ...]`。这里**不**清洗 notes：
    那段正文是用户逐条录入的，是否删除由调用方通过 `strip_notes` 决定。
    """
    candidates = Goods.objects.filter(
        notes__contains=LEGACY_SHOP_TOKEN,
        shop_name="",
    ).only("pk", "notes")
    updates = []
    for batch in _iter_batches(candidates):
        for goods in batch:
            shop_name = extract_legacy_shop_name(goods.notes)
            if shop_name:
                updates.append((goods.pk, shop_name, goods.notes))
    return updates


def collect_note_cleanups(Model, field="notes"):
    """挑出备注/描述里还留着 `店铺：` 整行、且删完不会变空串的记录。

    返回 `[(pk, before_text, after_text), ...]`。
    """
    lookup = {f"{field}__contains": LEGACY_SHOP_TOKEN}
    candidates = Model.objects.filter(**lookup).only("pk", field)
    updates = []
    for batch in _iter_batches(candidates):
        for row in batch:
            text = getattr(row, field)
            cleaned = strip_legacy_shop_lines(text)
            if cleaned != text and cleaned.strip():
                updates.append((row.pk, text, cleaned))
    return updates


def apply_goods_backfill(Goods, updates, strip_notes=False):
    """把 `collect_goods_updates` 的结果写回库，返回实际更新条数。"""
    changed = 0
    for pk, shop_name, notes in updates:
        fields = {"shop_name": shop_name}
        if strip_notes:
            fields["notes"] = strip_legacy_shop_lines(notes)
        changed += Goods.objects.filter(pk=pk).update(**fields)
    return changed


def apply_note_cleanup(Model, updates, field="notes"):
    """把 `collect_note_cleanups` 的结果写回库，返回实际更新条数。"""
    changed = 0
    for pk, _before, after in updates:
        changed += Model.objects.filter(pk=pk).update(**{field: after})
    return changed


def run_full_backfill(Goods, ThemeTemplate, Theme, strip_notes=False):
    """迁移用的一次性执行入口：Goods 回填 + 模板备注与主题描述清洗。"""
    goods_updates = collect_goods_updates(Goods)
    apply_goods_backfill(Goods, goods_updates, strip_notes=strip_notes)

    template_updates = collect_note_cleanups(ThemeTemplate, field="notes")
    apply_note_cleanup(ThemeTemplate, template_updates, field="notes")

    theme_updates = collect_note_cleanups(Theme, field="description")
    apply_note_cleanup(Theme, theme_updates, field="description")

    return {
        "goods_shop_name": len(goods_updates),
        "theme_template_notes": len(template_updates),
        "theme_description": len(theme_updates),
    }


__all__ = [
    "BATCH_SIZE",
    "LEGACY_SHOP_TOKEN",
    "apply_goods_backfill",
    "apply_note_cleanup",
    "collect_goods_updates",
    "collect_note_cleanups",
    "run_full_backfill",
]
