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
