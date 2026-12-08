from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('goods', '0054_ip_user_scope'),
    ]

    operations = [
        migrations.AddField(
            model_name='goods',
            name='shop_platform',
            field=models.CharField(blank=True, choices=[('taobao', '淘宝'), ('xiaohongshu', '小红书'), ('weidian', '微店')], default='', max_length=20, verbose_name='店铺类型'),
        ),
        migrations.AddField(
            model_name='goods',
            name='shop_name',
            field=models.CharField(blank=True, default='', max_length=200, verbose_name='店铺名称'),
        ),
        migrations.AddField(
            model_name='goods',
            name='shop_url',
            field=models.URLField(blank=True, default=None, max_length=500, null=True, verbose_name='店铺链接'),
        ),
    ]
