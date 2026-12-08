# 主题模板精简迁移（goods.0056）回滚手册

## 为什么需要单独一份手册

`0056_theme_template_slimdown` 删除了 `ThemeTemplate` 的三列：

| 列 | 原定义 | 反向迁移的问题 |
| --- | --- | --- |
| `name` | `CharField(max_length=200)`，**非空、无默认值** | 反向 `AddField` 要为已有行填值，但没有默认值 → 必然失败 |
| `characters` | `ManyToManyField` | 中间表已删，反向只能建空表，原关联关系不可恢复 |
| `purchase_date` | `DateField(null=True)` | 反向可加回，但原值是 `NULL`，等于没恢复 |

结论：**`python manage.py migrate goods 0055` 走不通，也不能恢复数据**。
回滚只有一条路——恢复数据库备份并回退代码。

## 回滚步骤（生产环境，192.168.3.150）

执行前先跑检查脚本，确认备份可用：

```bash
cd /usr/local/src/pickgoods/backend
python3 scripts/check_rollback_prereq.py --backup db.sqlite3.bak.preshop.<时间戳>
# 期望输出最后一行：结果: READY
```

> 服务器实际运行的是**系统 python3（3.10.12）**，不是 `backend/.venv`。
> 迁移与重启都必须用系统 `python3`，否则会用错 Django 版本。

### 1. 停服务

```bash
cd /usr/local/src/pickgoods/backend
kill -TERM "$(cat gunicorn.pid)"
# 确认已退出（不应再有 worker 进程）
ps -ef | grep "[g]unicorn"
```

### 2. 恢复数据库

```bash
cp -a db.sqlite3 db.sqlite3.before-rollback.$(date +%Y%m%d%H%M%S)
cp -a db.sqlite3.bak.preshop.<时间戳> db.sqlite3
chown root:root db.sqlite3
```

### 3. 回退代码

```bash
cd /usr/local/src/pickgoods
git stash list                    # 确认没有需要的本地改动
git reset --hard 3a13668          # baac64d 的父提交
```

### 4. 校验迁移状态

```bash
cd backend
python3 manage.py showmigrations goods | tail -5
# 应看到 [X] 0057 / [X] 0056 / [X] 0055 由备份里的 state 决定：
# 备份是 0054 状态时，这里会是「[ ] 0055」等未应用标记，属正常。
python3 manage.py check
```

> **重要**：恢复的备份是 `0054` 状态（迁移前的快照），而代码回退到 `3a13668`
> 后不存在 `0055/0056/0057` 这三个迁移文件，两者一致，无需再 `migrate`。
> 如果备份是更早的版本，按提示补齐即可。

### 5. 起服务

```bash
cd /usr/local/src/pickgoods/backend
python3 -m gunicorn ShiGu.wsgi:application \
  --bind 0.0.0.0:8000 --workers 4 --worker-class sync \
  --timeout 120 --keep-alive 5 \
  --max-requests 1000 --max-requests-jitter 50 \
  --pid /usr/local/src/pickgoods/backend/gunicorn.pid --daemon \
  --access-logfile /usr/local/src/pickgoods/backend/logs/gunicorn_access.log \
  --error-logfile /usr/local/src/pickgoods/backend/logs/gunicorn_error.log \
  --log-level info --capture-output --enable-stdio-inheritance
```

### 6. 冒烟

```bash
curl -s -o /dev/null -w '%{http_code}\n' http://192.168.3.150/
curl -s -o /dev/null -w '%{http_code}\n' http://192.168.3.150:8000/api/goods/   # 期望 403
ps -ef | grep "[g]unicorn" | wc -l                                              # 期望 5（1 master + 4 worker）
```

再登录前端抽查：谷子详情能打开、主题模板能读取、后台能进。

## 部分回滚（只回滚数据，不回滚代码）

如果问题只是「老模板的店铺行不该被清洗」，不需要整体回滚：

- `0057` 的回填结果记录在 `backend/logs/backfill_shop_<时间戳>.json`，
  每条都带 `before` / `after`，可以按 `id` 逐条还原 `ThemeTemplate.notes`
  与 `Theme.description`。
- 读时清洗逻辑在 `ThemeTemplateSerializer.to_representation`，删掉那几行即可
  让接口恢复原样（不改数据库）。

## 相关文件

| 文件 | 作用 |
| --- | --- |
| `backend/apps/goods/migrations/0056_theme_template_slimdown.py` | 精简迁移本身 |
| `backend/apps/goods/migrations/0057_backfill_shop_fields.py` | 店铺字段回填 |
| `backend/apps/goods/management/commands/backfill_goods_shop_fields.py` | 可 dry-run 的回填命令 |
| `backend/scripts/check_rollback_prereq.py` | 回滚前置条件检查（只读） |
