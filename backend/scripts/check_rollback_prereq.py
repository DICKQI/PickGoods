"""校验 `0056_theme_template_slimdown` 的回滚前置条件（只读）。

`0056` 删掉了 `ThemeTemplate.name` / `characters` / `purchase_date`。
其中 `name` 原本是**非空且无默认值**的 CharField，反向迁移会尝试加回一个
无默认值的非空列，SQLite 上直接失败。因此回滚只能走「恢复数据库备份 + 回退代码」，
本脚本用来在执行那一步之前确认条件是否真的满足。

只读：不写库、不改文件。退出码 0 = READY，1 = NOT READY。

用法::

    python scripts/check_rollback_prereq.py [--backup 路径]
"""
from __future__ import annotations

import argparse
import os
import sqlite3
import sys
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parents[1]
DEFAULT_DB = BASE_DIR / "db.sqlite3"

REQUIRED_TEMPLATE_FIELDS = {"id", "theme_id", "ip_id", "is_official", "notes", "created_at", "updated_at"}
REMOVED_TEMPLATE_FIELDS = {"name", "purchase_date"}


def check_backup(path: Path) -> tuple[bool, str]:
    if not path.exists():
        return False, f"备份不存在: {path}"
    size = path.stat().st_size
    if size < 1024:
        return False, f"备份文件过小（{size} 字节），可能不是有效数据库"
    try:
        connection = sqlite3.connect(f"file:{path}?mode=ro", uri=True)
        try:
            result = connection.execute("PRAGMA integrity_check").fetchone()
        finally:
            connection.close()
    except sqlite3.DatabaseError as exc:
        return False, f"备份无法作为 SQLite 打开: {exc}"
    if not result or result[0] != "ok":
        return False, f"备份完整性检查失败: {result}"
    return True, f"备份可用（{size / 1024 / 1024:.1f} MB，integrity_check=ok）"


def template_columns(db_path: Path) -> set[str]:
    connection = sqlite3.connect(f"file:{db_path}?mode=ro", uri=True)
    try:
        rows = connection.execute("PRAGMA table_info(goods_themetemplate)").fetchall()
    finally:
        connection.close()
    return {row[1] for row in rows}


def main() -> int:
    parser = argparse.ArgumentParser(description="校验主题模板精简迁移的回滚前置条件")
    parser.add_argument(
        "--backup",
        default=os.environ.get("PICKGOODS_DB_BACKUP", ""),
        help="数据库备份路径；也可用环境变量 PICKGOODS_DB_BACKUP 指定",
    )
    args = parser.parse_args()

    problems: list[str] = []
    notes: list[str] = []

    if args.backup:
        backup_path = Path(args.backup)
        ok, message = check_backup(backup_path)
        (notes if ok else problems).append(message)
    else:
        problems.append(
            "未指定备份路径：回滚 0056 必须恢复数据库备份，请用 --backup 指定"
            "（或设置 PICKGOODS_DB_BACKUP）"
        )

    if DEFAULT_DB.exists():
        columns = template_columns(DEFAULT_DB)
        if not columns:
            problems.append("当前库中找不到 goods_themetemplate 表")
        else:
            missing = REQUIRED_TEMPLATE_FIELDS - columns
            if missing:
                problems.append(f"当前库缺少字段: {sorted(missing)}")
            still_there = REMOVED_TEMPLATE_FIELDS & columns
            if still_there:
                notes.append(f"当前库仍保留已删除字段（未执行 0056？）: {sorted(still_there)}")
            else:
                notes.append("当前库已应用 0056（name / purchase_date 已不存在）")
    else:
        problems.append(f"当前数据库不存在: {DEFAULT_DB}")

    notes.append("回滚步骤见 docs/theme-template-slimdown-rollback.md")

    print("== 主题模板精简迁移回滚前置检查 ==")
    for note in notes:
        print(f"  [ok]   {note}")
    for problem in problems:
        print(f"  [fail] {problem}")

    if problems:
        print("\n结果: NOT READY")
        return 1
    print("\n结果: READY")
    return 0


if __name__ == "__main__":
    sys.exit(main())
