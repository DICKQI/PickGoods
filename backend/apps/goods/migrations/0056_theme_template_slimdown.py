"""精简 ThemeTemplate：移除 name / characters / purchase_date。

**本迁移正向不可逆。**

`name` 原本是非空且无默认值的 CharField，反向 AddField 要为已有行填值却没有
默认值，在 SQLite 上会直接失败；`characters` 的中间表删除后关联关系无法重建。
因此 `migrate goods 0055` 走不通，回滚只能恢复数据库备份 + 回退代码。

回滚步骤见 `docs/theme-template-slimdown-rollback.md`；
执行前请先跑 `backend/scripts/check_rollback_prereq.py` 校验备份可用。
"""
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('goods', '0055_goods_shop_fields'),
    ]

    operations = [
        migrations.RemoveField(
            model_name='themetemplate',
            name='characters',
        ),
        migrations.RemoveField(
            model_name='themetemplate',
            name='name',
        ),
        migrations.RemoveField(
            model_name='themetemplate',
            name='purchase_date',
        ),
        migrations.AlterField(
            model_name='theme',
            name='description',
            field=models.TextField(blank=True, default='工艺：\n画师：\n主题：', help_text='主题的详细描述信息', null=True, verbose_name='主题描述'),
        ),
    ]
