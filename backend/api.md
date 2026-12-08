## 谷子检索系统 API 文档（后端：Django + DRF）

面向：前端工程师（Vue / React 等）

说明：
- 所有接口默认返回 `application/json`。
- 谷子列表接口（`GET /api/goods/`）已启用分页，返回格式包含总数、当前页码、上一页/下一页页码等信息。其他列表接口暂未启用分页。
- 图片字段为 URL 字符串，真实存储可对接本地或云存储（OSS/COS）。

---

## 一、数据库模型与字段说明

### 1.1 位置模块（`apps.location`）

#### `StorageNode` 收纳节点表

用于表示房间 / 柜子 / 层 / 抽屉等树状结构。

| 字段名       | 类型              | 说明                                                                 |
| ------------ | ----------------- | -------------------------------------------------------------------- |
| `id`         | Integer (PK)      | 自增主键                                                             |
| `name`       | Char(50)          | 节点名称，如：`卧室`、`A1柜`、`第三层`                               |
| `parent`     | FK -> `StorageNode` | 父节点 ID，顶层节点为 `null`                                         |
| `path_name`  | Char(200), 索引   | 冗余完整路径，如：`书房/书架A/第3层`                                |
| `image`      | Image(URL)        | 位置照片 URL，可用于显示柜子 / 抽屉的实景图                         |
| `description`| Text              | 备注，如：`靠窗的那一侧`                                             |
| `order`      | Integer           | 同级展示顺序，越小越靠前                                             |

---

### 1.2 谷子模块（`apps.goods`）

#### `IP` 作品来源表

| 字段名         | 类型                  | 说明                                                  |
| -------------- | --------------------- | ----------------------------------------------------- |
| `id`           | Integer (PK)          | 自增主键                                              |
| `name`         | Char(100), 索引       | 作品名，如：`崩坏：星穹铁道`；唯一性按归属域判定（见下） |
| `user`         | FK -> `User` (可空, 索引) | **归属用户**：为空=管理员维护的官方全局 IP；非空=用户自建的个人 IP（**仅归属者本人可见可写**；管理员在前台同样看不到他人的个人 IP，运营查看走 `/api/admin/ips/` 或 Django admin） |
| `subject_type` | Integer (可空)        | 作品类型：`1`=书籍, `2`=动画, `3`=音乐, `4`=游戏, `6`=三次元/特摄 |
| `order`        | Integer               | 展示排序，越小越靠前，默认 `0`                        |
| `bgm_subject_id`| Integer (可空)       | 绑定的 BGM 作品 ID，用于 BGM 增量同步；唯一性按归属域判定 |
| `cover_image`  | Char(500) (可空)      | 作品封面：库里存**服务器托管**的 `/media/ips/covers/xxx.jpg`，接口对外拼成绝对 URL。写入时外链一律由后端下载转存（`cover_cache`），客户端不再直连 Bangumi CDN；为空时前端用首字占位 |
| `cover_checked_at` | DateTime (可空)   | 最近一次**得出结论**的封面解析时间（命中或未命中），用于节流重试；网络失败（含封面下载失败）不写入 |

> **唯一性（按归属域）**：
>
> - 官方域（`user IS NULL`）：`name` 全局唯一、`bgm_subject_id` 全局唯一；
> - 个人域（`user` 非空）：`(user, name)` 唯一、`(user, bgm_subject_id)` 唯一——多个用户可以各自导入同一部 BGM 作品；
> - 官方域与个人域互不影响，但**个人 IP 不得与官方 IP 同名**（创建时返回 400，提示直接使用官方作品）。

#### `IPKeyword` IP 多关键词表

用于为同一个 IP 维护**多个别名 / 关键词**，例如：`星铁`、`崩铁`、`HSR`、`星穹铁道` 等，便于搜索。

| 字段名  | 类型              | 说明                                                         |
| ------- | ----------------- | ------------------------------------------------------------ |
| `id`    | Integer (PK)      | 自增主键                                                     |
| `ip`    | FK -> `IP`        | 所属 IP 作品                                                 |
| `value` | Char(50), 索引    | 关键词 / 别名，例如：`星铁`、`崩铁`、`HSR` 等                |

> 约束：同一 `ip` 下 `value` 唯一（防止重复录入相同别名）。

#### `Character` 角色表

| 字段名   | 类型                | 说明                                      |
| -------- | ------------------- | ----------------------------------------- |
| `id`     | Integer (PK)        | 自增主键                                  |
| `ip`     | FK -> `IP`          | 所属作品                                  |
| `name`   | Char(100), 索引     | 角色名，如：`流萤`                        |
| `avatar` | Char(500，可空)    | 角色头像路径或URL。可以是服务器内的相对路径（如 `characters/xxx.jpg`）或外部URL（如 `https://example.com/avatar.jpg`）。支持文件上传和URL字符串两种方式  |
| `gender` | Char(10)            | 角色性别：`male`(男) / `female`(女) / `other`(其他)，默认 `female` |

> 约束：同一 `ip` 下 `name` 唯一。

#### `Category` 品类表

用于表示品类的树状结构，例如：`周边` -> `吧唧` -> `圆形吧唧`。

| 字段名     | 类型                    | 说明                                                                 |
| ---------- | ----------------------- | -------------------------------------------------------------------- |
| `id`       | Integer (PK)            | 自增主键                                                             |
| `name`     | Char(50)                | 品类名，如：`吧唧`、`立牌`。不同父节点下可以有同名子节点              |
| `parent`   | FK -> `Category` (可空)  | 父级品类 ID，顶层品类为 `null`                                       |
| `path_name`| Char(200), 索引         | 冗余完整路径，如：`周边/吧唧/圆形吧唧`                              |
| `color_tag`| Char(20，可空)          | 颜色标签，用于UI展示的颜色标识，例如：`#FF5733`                    |
| `order`    | Integer                 | 同级展示顺序，越小越靠前，默认 0                                     |
| `shape_type`| Char(20，可空)        | 形状类型标记：`round`(圆形) / `square`(正方形) / `rectangle`(长方形)。影响图片分类引擎的建议排序 |

#### `Theme` 主题表

| 字段名       | 类型              | 说明                                      |
| ------------ | ----------------- | ----------------------------------------- |
| `id`         | Integer (PK)      | 自增主键                                  |
| `name`       | Char(100), 唯一, 索引 | 主题名称，如：`夏日主题`、`节日主题`、`限定主题` |
| `description`| Text，可空        | 主题描述，如：`2024年夏季限定主题`         |
| `created_at` | DateTime，可空    | 创建时间                                  |

#### `ThemeImage` 主题附加图片表

| 字段名     | 类型           | 说明                                    |
| ---------- | -------------- | --------------------------------------- |
| `id`       | Integer (PK)   | 自增主键                                |
| `theme`    | FK -> `Theme`  | 所属主题                                |
| `image`    | Image          | 主题附加图片，存储路径：`themes/extra/` |
| `label`    | Char(100)，可空 | 图片标签，如：海报、物料细节            |
| `created_at` | DateTime，可空 | 创建时间                                |

#### `Goods` 谷子核心表

| 字段名         | 类型                         | 说明                                                                 |
| -------------- | ---------------------------- | -------------------------------------------------------------------- |
| `id`           | UUID (PK)                    | 谷子唯一资产编号（字符串 UUID）                                     |
| `name`         | Char(200), 索引              | 谷子名称，如：`流萤花火双人立牌`                                   |
| `ip`           | FK -> `IP`                   | 所属作品                                                             |
| `characters`   | M2M -> `Character[]`         | 关联角色列表（多对多关系），例如双人立牌可同时关联流萤和花火       |
| `category`     | FK -> `Category`             | 品类                                                                 |
| `theme`        | FK -> `Theme` (可空)         | 主题，允许为空（如：夏日主题、节日主题等）                            |
| `location`     | FK -> `StorageNode` (可空)   | 物理存放位置，允许为空（尚未收纳 / 在路上等）                       |
| `main_photo`   | Image(URL，可空)             | 主展示图（列表页和详情主图）                                        |
| `quantity`     | PositiveInteger              | 数量，默认为 1                                                       |
| `price`        | Decimal(10,2，可空)          | 购入单价                                                             |
| `purchase_date`| Date，可空                   | 入手日期                                                             |
| `is_official`  | Boolean                      | 是否官谷，默认 `true`                                               |
| `shop_platform` | Char(20)，可空                | 店铺类型：`taobao`(淘宝)、`xiaohongshu`(小红书)、`weidian`(微店)；传 `null` 视为空 |
| `shop_name`    | Char(200)，可空               | 店铺名称                                                             |
| `shop_url`     | URL(500)，可空                | 店铺链接，仅允许 `http`/`https`；空白串归一为 `null`                 |
| `status`       | Char(20)                     | 状态：`draft`(草稿)、`in_cabinet`(在馆)、`outdoor`(出街中)、`sold`(已售出)        |
| `notes`        | Text，可空                   | 备注，如：瑕疵说明、购入渠道等                                      |
| `created_at`   | DateTime                     | 创建时间                                                             |
| `updated_at`   | DateTime                     | 更新时间                                                             |

#### `GuziImage` 谷子补充图片表

| 字段名  | 类型                     | 说明                                          |
| ------- | ------------------------ | --------------------------------------------- |
| `id`    | Integer (PK)             | 自增主键                                      |
| `guzi`  | FK -> `Goods`            | 所属谷子                                      |
| `image` | Image(URL)               | 补充图片 URL                                  |
| `label` | Char(100，可空)         | 图片标签，如：`背板细节`、`瑕疵点` 等         |
| `order` | PositiveInteger          | 排序值，值越小越靠前；详情按该字段升序返回    |

#### `Showcase` 展柜表

用于自定义展示谷子，用户可以创建多个展柜，每个展柜可以包含多个分类（归纳）。

| 字段名        | 类型                  | 说明                                                                 |
| ------------- | --------------------- | -------------------------------------------------------------------- |
| `id`          | UUID (PK)             | 展柜唯一ID（字符串 UUID）                                            |
| `name`        | Char(200), 索引       | 展柜名称                                                             |
| `description` | Text，可空            | 展柜描述                                                             |
| `cover_image` | Image(URL，可空)       | 封面图片 URL                                                         |
| `order`       | BigInteger            | 排序值，值越小越靠前，默认0                                          |
| `is_public`   | Boolean               | 是否公开，默认 `true`（预留字段，用于未来扩展）                      |
| `created_at`  | DateTime              | 创建时间                                                             |
| `updated_at`  | DateTime              | 更新时间                                                             |

#### `ShowcaseGoods` 展柜谷子关联表

用于将谷子添加到展柜中，同一谷子在同一展柜中只能出现一次。

| 字段名      | 类型                         | 说明                                                                 |
| ----------- | ---------------------------- | -------------------------------------------------------------------- |
| `id`        | UUID (PK)                    | 关联唯一ID（字符串 UUID）                                            |
| `showcase`  | FK -> `Showcase`             | 所属展柜                                                             |
| `goods`     | FK -> `Goods`                | 关联谷子（PROTECT，防止误删谷子）                                   |
| `order`     | BigInteger                   | 排序值，用于在分类内排序，值越小越靠前，默认0                         |
| `notes`     | Text，可空                   | 备注，在展柜中的特殊说明                                             |
| `created_at`| DateTime                     | 创建时间                                                             |
| `updated_at`| DateTime                     | 更新时间                                                             |

> 约束：同一展柜下同一谷子唯一（`unique_together (showcase, goods)`）。

---

### 1.3 用户模块（`apps.users`）

#### `Role` 角色表

用于标识系统内的角色，例如：`admin`（管理员）、`user`（普通用户）等。

| 字段名      | 类型             | 说明                         |
| ----------- | ---------------- | ---------------------------- |
| `id`        | Integer (PK)     | 自增主键                     |
| `name`      | Char(50), 唯一, 索引 | 角色名称，如：`admin`、`user` |
| `created_at`| DateTime         | 创建时间                     |

> 说明：当前版本中，**是否为管理员**由 `User.role.name` 是否等于 `"admin"` 判断（区分大小写前会统一转为小写）。

#### `User` 用户表

系统自建的用户表，不继承 Django 自带 `auth_user`。所有业务数据（如谷子、展柜、收纳位置等）的“所属用户”字段都指向该表。

| 字段名      | 类型                 | 说明                                                                 |
| ----------- | -------------------- | -------------------------------------------------------------------- |
| `id`        | Integer (PK)         | 自增主键                                                             |
| `username`  | Char(150), 唯一, 索引| 登录用户名，唯一；建议只包含字母、数字、下划线，不区分大小写逻辑由上层控制 |
| `password`  | Char(255)            | **密码哈希**（使用 Django 内置加密算法存储，接口永不返回原文密码）   |
| `role`      | FK -> `Role`         | 用户角色，配合 RBAC 控制权限；删除角色时被 `PROTECT`，无法误删      |
| `is_active` | Boolean              | 是否启用该账号，默认 `true`；禁用后无法登录                          |
| `created_at`| DateTime             | 创建时间                                                             |
| `updated_at`| DateTime             | 最近更新时间                                                         |

> 补充：
> - 模型内部提供 `set_password(raw_password)` / `check_password(raw_password)` 方法，统一处理密码加密与校验。
> - 为了兼容 DRF 的认证逻辑，`User` 实现了只读属性 `is_authenticated`，永远返回 `true`（只要通过认证中间件拿到的就是已登录用户）。

#### `Permission` 权限表（预留）

用于预留更细粒度的权限控制，目前版本主要仍以角色维度（`Role`）结合策略控制，尚未在业务接口中直接使用该表。

| 字段名      | 类型             | 说明                         |
| ----------- | ---------------- | ---------------------------- |
| `id`        | Integer (PK)     | 自增主键                     |
| `code`      | Char(100), 唯一, 索引 | 权限编码，如：`goods.view`、`goods.edit` 等 |
| `name`      | Char(100)        | 权限名称，便于后台管理展示   |
| `created_at`| DateTime         | 创建时间                     |

---

## 二、鉴权与通用说明

当前版本已接入 **自建用户体系 + JWT Token 鉴权**，所有业务接口默认要求登录。

- **认证方式**：HTTP Header 携带 `Authorization: Bearer <access_token>`
- **获取 Token**：通过账号注册/登录接口获取 `access_token`
- **未登录/Token 无效**：除登录/注册接口外，访问任意 API 将返回 `401 Unauthorized`
- **登出语义**：当前版本采用**无状态 JWT**，服务端不维护会话或 Token 黑名单；调用登出接口仅表示前端应删除本地缓存的 Token，一旦 Token 泄露，在过期前仍可能被他方使用

错误响应统一使用 DRF 默认格式，例如：

```json
{
  "detail": "Not found."
}
```

以及未认证示例：

```json
{
  "detail": "Authentication credentials were not provided."
}
```

--- 

### 2.1 账号注册（获取 Token）

- **URL**：`POST /api/auth/register/`
- **说明**：
  - 创建新用户并返回用于后续调用的 `access_token`
  - 注册成功后无需再单独登录，可直接使用返回的 Token 调用其它接口
- **是否需要携带 Authorization**：否

#### 请求体（JSON）

```json
{
  "username": "test1",
  "password": "12345678"
}
```

字段说明：

| 字段名     | 类型   | 必填 | 说明                 |
| ---------- | ------ | ---- | -------------------- |
| `username` | string | 是   | 登录用户名（唯一）   |
| `password` | string | 是   | 登录密码，最少 6 位  |

#### 响应示例

```json
{
  "access_token": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9....",
  "token_type": "Bearer",
  "expires_in": 604800
}
```

字段说明：

| 字段名         | 类型   | 说明                                      |
| -------------- | ------ | ----------------------------------------- |
| `access_token` | string | JWT Token，后续通过 Authorization 传入   |
| `token_type`   | string | 固定为 `"Bearer"`                         |
| `expires_in`   | int    | 过期时间（秒），默认 7 天                 |

---

### 2.2 账号登录（获取 Token）

- **URL**：`POST /api/auth/login/`
- **说明**：使用已注册的账号密码获取新的 `access_token`
- **是否需要携带 Authorization**：否

#### 请求体（JSON）

```json
{
  "username": "test1",
  "password": "12345678"
}
```

字段说明同 2.1。

#### 响应示例

与注册接口相同：

```json
{
  "access_token": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9....",
  "token_type": "Bearer",
  "expires_in": 604800
}
```

> 前端推荐：将 `access_token` 缓存到本地（如 LocalStorage），并在所有后续请求的 Header 中附加：
>
> ```http
> Authorization: Bearer <access_token>
> ```

---

### 2.3 获取当前登录用户信息

- **URL**：`GET /api/auth/me/`
- **说明**：根据 Header 中携带的 Token 返回当前登录用户的基础信息
- **是否需要携带 Authorization**：是

#### 请求头

```http
Authorization: Bearer <access_token>
```

#### 响应示例

```json
{
  "id": 1,
  "username": "test1",
  "role": "User"
}
```

字段说明：

| 字段名     | 类型   | 说明             |
| ---------- | ------ | ---------------- |
| `id`       | int    | 用户 ID          |
| `username` | string | 用户名           |
| `role`     | string | 角色名称：`User` / `Admin` |
| `account_type` | string | 业务身份：`collector`（吃谷人）/ `club`（社团） |
| `bgm_token_is_set` | bool | 是否已配置个人 Bangumi Access Token |
| `bgm_token_hint` | string \| null | 个人 Token 的掩码提示（如 `****abcd`），**永不返回原文** |
| `personal_ip_enabled` | bool | 个人 IP 功能是否开放（服务端 `PERSONAL_IP_ENABLED=0` 时为 `false`，前端据此隐藏入口） |

> 角色说明：
>
> - `User`：普通用户，只能访问/修改自己的私有数据（Goods / Theme / Showcase / StorageNode）
> - `Admin`：管理员，可管理公共元数据（IP / 角色 / 品类），并可查看所有用户数据

---

### 2.5 个人 Bangumi Access Token（保存 / 清除）

- **URL**：`POST /api/auth/me/bgm-token/`、`DELETE /api/auth/me/bgm-token/`
- **说明**：
  - 个人 Token 只用于**该账号自己**的 Bangumi 搜索、导入与同步请求；服务端不会用别人的 Token 代跑。
  - 管理员未填写个人 Token 时，回落到服务端环境变量里的 Token（`BGM_ACCESS_TOKEN`）。
  - 响应中**永不返回 Token 原文**，只返回 `is_set` 与 `****abcd` 掩码。

##### 请求体（JSON，POST）

```json
{ "access_token": "xxxxxxxxxxxxxxxx" }
```

| 字段名 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `access_token` | string | 是 | 个人 Bangumi Access Token，1–200 字符，不允许包含空白 |

##### 响应示例

```json
{ "is_set": true, "hint": "****abcd" }
```

- `DELETE` 清除已保存的 Token，返回 `{"is_set": false, "hint": null}`。

---

### 2.4 账号登出

- **URL**：`DELETE /api/auth/logout/`
- **说明**：
  - 使用当前请求头中的 JWT Token 执行“登出”动作
  - 由于后端采用无状态 JWT，本接口不会在服务端持久化会话或写入黑名单
  - 前端在该接口返回成功（204）后，**必须删除本地缓存的 Token**（如 LocalStorage 中的 `access_token`）
- **是否需要携带 Authorization**：是

#### 请求头

```http
Authorization: Bearer <access_token>
```

#### 响应

- 成功：
  - 状态码：`204 No Content`
  - 响应体：无（空响应体）
- 失败：
  - 未携带或 Token 无效时，由全局认证返回 `401 Unauthorized`，错误格式同前文“鉴权与通用说明”中的示例

---

## 三、位置相关 API

### 3.1 获取位置树（一次性下发）

> **鉴权说明**：本章节所有接口均需要登录，并在请求头携带 `Authorization: Bearer <access_token>`。  
> 若未登录将返回 `401 Unauthorized`。***

- **URL**：`GET /api/location/tree/`
- **说明**：
  - 返回所有 `StorageNode` 的扁平列表（含父子关系）。
  - 前端在内存中使用 `id`/`parent` 组装树结构（建议存入 Pinia/Vuex）。

#### 请求参数

无（后续如需分页/筛选再扩展）。

#### 响应示例

```json
[
  {
    "id": 1,
    "name": "卧室",
    "parent": null,
    "path_name": "卧室",
    "order": 0
  },
  {
    "id": 2,
    "name": "书桌左侧柜子",
    "parent": 1,
    "path_name": "卧室/书桌左侧柜子",
    "order": 10
  },
  {
    "id": 3,
    "name": "第一层",
    "parent": 2,
    "path_name": "卧室/书桌左侧柜子/第一层",
    "order": 0
  }
]
```

字段说明同上文 `StorageNode` 表。

---

### 3.2 列表 / 新建收纳节点（后台使用）

- **URL**：`GET /api/location/nodes/`
- **URL**：`POST /api/location/nodes/`

#### GET 请求

用于后台管理页面展示所有节点（可配合前端表格）。

**请求参数**：暂不支持筛选/分页，后续如需要可以扩展。

**响应示例**：

```json
[
  {
    "id": 1,
    "name": "卧室",
    "parent": null,
    "path_name": "卧室",
    "order": 0,
    "image": null,
    "description": "主卧房间"
  }
]
```

#### POST 请求

**请求体（JSON）**：

```json
{
  "name": "第一层",
  "parent": 2,
  "path_name": "卧室/书桌左侧柜子/第一层",
  "order": 0,
  "description": "常用立牌"
}
```

说明：
- `parent`：上级节点 ID，顶层节点可为 `null`。
- `path_name`：完整路径，**可选字段**。如果不提供，系统会根据父节点自动生成：
  - 有父节点：`父节点路径 + "/" + 当前节点名称`
  - 无父节点（根节点）：直接使用节点名称
- `image`：如走表单上传，可使用 `multipart/form-data`；本项目示例以 URL 存储为主。

**响应**：返回创建后的节点详情（同 3.3.1）。

---

### 3.3 收纳节点详情 / 更新 / 删除接口

#### 3.3.1 获取收纳节点详情

- **URL**：`GET /api/location/nodes/{id}/`
- **说明**：获取单个收纳节点的详细信息。

##### 路径参数

| 参数名 | 类型 | 说明            |
| ------ | ---- | --------------- |
| `id`   | int  | 收纳节点主键 `id` |

##### 响应示例

```json
{
  "id": 3,
  "name": "第一层",
  "parent": 2,
  "path_name": "卧室/书桌左侧柜子/第一层",
  "order": 0,
  "image": null,
  "description": "常用立牌"
}
```

**字段说明**：同 `StorageNode` 表字段说明。

---

#### 3.3.2 更新收纳节点

- **URL**：`PUT /api/location/nodes/{id}/`（完整更新）
- **URL**：`PATCH /api/location/nodes/{id}/`（部分更新）
- **说明**：更新收纳节点信息。当父节点或名称改变时，系统会自动更新 `path_name`。

##### 路径参数

| 参数名 | 类型 | 说明            |
| ------ | ---- | --------------- |
| `id`   | int  | 收纳节点主键 `id` |

##### 请求体（JSON）

**完整更新（PUT）**：

```json
{
  "name": "第一层（更新）",
  "parent": 2,
  "path_name": "卧室/书桌左侧柜子/第一层（更新）",
  "order": 10,
  "description": "更新后的备注"
}
```

**部分更新（PATCH）**：

```json
{
  "name": "第一层（更新）",
  "order": 10
}
```

##### 字段说明

| 字段名       | 类型   | 必填 | 说明                                                                 |
| ------------ | ------ | ---- | -------------------------------------------------------------------- |
| `name`       | string | 否   | 节点名称，最大长度50字符（PUT 必填，PATCH 可选）                    |
| `parent`     | int    | 否   | 父节点 ID，顶层节点可为 `null`（PUT 必填，PATCH 可选）              |
| `path_name`  | string | 否   | 完整路径，**可选字段**。如果不提供且父节点或名称改变，系统会自动重新生成 |
| `order`      | int    | 否   | 排序值，默认 0                                                       |
| `image`      | string | 否   | 位置照片 URL，如通过表单上传可使用 `multipart/form-data`            |
| `description`| string | 否   | 备注信息                                                             |

##### 响应

返回更新后的节点详情（同 3.3.1）。

> **注意**：
> - 如果更新了 `parent` 或 `name`，且未提供 `path_name`，系统会自动根据新的父节点和名称重新生成 `path_name`。
> - 如果明确提供了 `path_name`，则使用提供的值。

---

#### 3.3.3 删除收纳节点

- **URL**：`DELETE /api/location/nodes/{id}/`
- **说明**：删除指定的收纳节点。删除父节点时，会**级联删除所有子节点**，并**自动取消所有关联商品的 location 关联**（将商品的 `location` 字段设置为 `null`）。

##### 路径参数

| 参数名 | 类型 | 说明            |
| ------ | ---- | --------------- |
| `id`   | int  | 收纳节点主键 `id` |

##### 删除行为说明

1. **级联删除**：删除父节点时，会递归删除所有子节点（包括子节点的子节点等）。
2. **商品关联处理**：删除节点前，系统会自动将所有关联到该节点及其子节点的商品的 `location` 字段设置为 `null`，确保数据一致性。
3. **事务保护**：删除操作在数据库事务中执行，确保原子性。

##### 响应

- 成功：返回 `204 No Content`
- 失败：如果节点不存在，返回 `404 Not Found`

##### 示例

假设有以下节点结构：
```
卧室 (id: 1)
  └── 书桌左侧柜子 (id: 2)
      └── 第一层 (id: 3)
```

删除 `书桌左侧柜子`（id: 2）时：
- 会同时删除 `第一层`（id: 3）
- 所有关联到节点 2 和节点 3 的商品的 `location` 字段会被设置为 `null`

---

#### 3.3.4 获取收纳节点下的所有商品

- **URL**：`GET /api/location/nodes/{id}/goods/`
- **说明**：获取指定收纳节点下的所有商品列表。支持查询参数控制是否包含子节点下的商品。

##### 路径参数

| 参数名 | 类型 | 说明            |
| ------ | ---- | --------------- |
| `id`   | int  | 收纳节点主键 `id` |

##### 查询参数（全部可选）

| 参数名            | 类型    | 说明                                                                 |
| ----------------- | ------- | -------------------------------------------------------------------- |
| `include_children`| boolean | 是否包含子节点下的商品，默认 `false`（只查询当前节点）。设置为 `true` 时，会递归查询所有子节点（包括子节点的子节点）下的商品 |
| `page`            | int     | 分页页码（DRF 默认分页）                                             |

##### 响应示例

**只查询当前节点（默认）**：

```http
GET /api/location/nodes/3/goods/
```

**包含所有子节点**：

```http
GET /api/location/nodes/2/goods/?include_children=true
```

**响应（分页）**：

```json
{
  "count": 5,
  "next": null,
  "previous": null,
  "results": [
    {
      "id": "e4c1cb33-5cd3-4f94-bfc7-9de0b99f5a10",
      "name": "流萤花火双人立牌",
      "ip": {
        "id": 1,
        "name": "崩坏：星穹铁道",
        "subject_type": 4
      },
      "character": {
        "id": 5,
        "name": "流萤",
        "ip": {
          "id": 1,
          "name": "崩坏：星穹铁道",
          "subject_type": 4
        }
      },
      "category": {
        "id": 2,
        "name": "立牌",
        "parent": 1,
        "path_name": "周边/立牌",
        "color_tag": "#FFC300",
        "order": 10
      },
      "location_path": "卧室/书桌左侧柜子/第一层",
      "main_photo": "https://cdn.example.com/goods/main/xxx.jpg",
      "status": "in_cabinet",
      "quantity": 1
    }
  ]
}
```

**字段说明**：
- 返回格式与 `GET /api/goods/` 列表接口相同，使用 `GoodsListSerializer`（瘦身字段）。
- 商品按创建时间倒序排列（最新的在前）。

##### 使用场景

- **查看单个节点下的商品**：`GET /api/location/nodes/3/goods/`
- **查看节点及其所有子节点下的商品**：`GET /api/location/nodes/2/goods/?include_children=true`
  - 例如：查询"书桌左侧柜子"（id: 2）及其下所有层级（如"第一层"、"第二层"等）的商品

---

## 四、谷子检索与详情 API

> **鉴权说明**：本章节所有接口均需要登录，并在请求头携带 `Authorization: Bearer <access_token>`。  
> 返回的数据已经根据当前用户做了隔离：普通用户只会看到/操作自己的谷子；管理员可查看全部。***
### 4.1 谷子列表检索（高性能列表）

- **URL**：`GET /api/goods/`
- **说明**：
  - 用于“快速检索页 / 云展柜列表页”。
  - 返回瘦身字段：**不包含备注、补充图等大字段**。
  - 支持多维过滤（IP/角色/品类/状态/位置）+ 文本搜索。

#### 查询参数（全部可选）

| 参数名        | 类型   | 说明                                                                                          |
| ------------- | ------ | --------------------------------------------------------------------------------------------- |
| `ip`          | int    | IP ID，精确过滤，例如 `/api/goods/?ip=1`                                                     |
| `character`   | int    | 单个角色 ID，精确过滤，例如 `?character=5`。匹配包含该角色的谷子                             |
| `category`    | int    | **品类树筛选**：传入任意层级品类 ID，匹配该品类及其所有子品类下的谷子。例如：<br>- 选择"吧唧"（ID=2）可筛选出"58mm吧唧"和"75mm吧唧"等所有子品类下的谷子<br>- 选择"58mm吧唧"（ID=5）只筛选出该品类下的谷子 |
| `theme`       | int    | 主题 ID，精确过滤，例如 `/api/goods/?theme=1`                                               |
| `status`      | string | 单状态过滤：`draft` / `in_cabinet` / `outdoor` / `sold`                                     |
| `status__in`  | string | **多状态过滤**：逗号分隔的状态列表，如：`in_cabinet,sold`                                   |
| `is_official` | bool   | 是否官谷筛选：`true`=只看官谷，`false`=只看非官谷。不传则不过滤                               |
| `has_main_photo` | bool | 主图筛选：`true`=只看有主图的谷子，`false`=只看无主图的谷子。不传则不过滤                    |
| `location`    | int    | 位置节点 ID，过滤收纳在某一具体节点下的谷子                                                 |
| `search`      | string | 轻量模糊搜索：会同时在 `Goods.name`、`IP.name`、`IPKeyword.value`、`Character.name` 上匹配    |
| `group_by`    | string | **分组显示**：按指定字段分组显示谷子列表。可选值：`ip`（IP作品）、`character`（角色）、`category`（品类）、`theme`（主题）。使用此参数时，返回格式与普通列表相同，只是谷子按分组字段排序，同一分组的谷子会聚集在一起 |
| `page`        | int    | 分页页码，从 1 开始，例如 `?page=1` 表示第一页                                               |
| `page_size`   | int    | 每页数量，默认 18 条，最大 100 条，例如 `?page_size=50`                                      |

> 示例 1：检索"星铁 + 流萤 + 吧唧（包含所有子品类），当前在馆"的所有谷子：
>
> `/api/goods/?ip=1&character=5&category=2&status=in_cabinet&search=流萤`
>
> 说明：如果品类是树形结构（如"吧唧"下有"58mm吧唧/75mm吧唧"），使用 `category=2`（"吧唧"的ID）会自动包含所有子品类的谷子。如果只想筛选"58mm吧唧"，使用 `category=5`（"58mm吧唧"的ID）即可。
>
> 示例 2：检索"星铁 + 流萤 + 吧唧（包含所有子品类），当前在馆 **或 已售出**"的所有谷子（多状态）：
>
> `/api/goods/?ip=1&character=5&category=2&status__in=in_cabinet,sold&search=流萤`
>
> 示例 3：只检索 **官谷**：
>
> `/api/goods/?is_official=true`
>
> 示例 4：只检索 **非官谷**：
>
> `/api/goods/?is_official=false`
>
> 示例 5：如果 IP `崩坏：星穹铁道` 额外配置了关键词 `崩铁`、`HSR`，则：
>
> `/api/goods/?search=崩铁` 或 `/api/goods/?search=HSR` 也可以命中该 IP 及其下所有相关谷子。
>
> 示例 6：检索指定主题的谷子：
>
> `/api/goods/?theme=1`（筛选主题ID为1的所有谷子）
>
> 示例 7：按 IP 作品分组显示谷子：
>
> `/api/goods/?group_by=ip`（按 IP 作品分组显示所有谷子）
>
> 示例 8：按角色分组显示星铁的谷子：
>
> `/api/goods/?ip=1&group_by=character`（筛选星铁的谷子，并按角色分组显示）
>
> 示例 9：按品类分组显示流萤的谷子：
>
> `/api/goods/?character=5&group_by=category`（筛选流萤的谷子，并按品类分组显示）

#### 响应示例（分页）

**第一页示例**：

```json
{
  "count": 45,
  "page": 1,
  "page_size": 18,
  "next": 2,
  "previous": null,
  "results": [
    {
      "id": "e4c1cb33-5cd3-4f94-bfc7-9de0b99f5a10",
      "name": "流萤花火双人立牌",
      "user": {
        "id": 1,
        "username": "test1"
      },
      "ip": {
        "id": 1,
        "name": "崩坏：星穹铁道",
        "subject_type": 4
      },
      "characters": [
        {
          "id": 5,
          "name": "流萤",
          "ip": {
            "id": 1,
            "name": "崩坏：星穹铁道",
            "subject_type": 4
          },
          "avatar": null,
          "gender": "female"
        },
        {
          "id": 6,
          "name": "花火",
          "ip": {
            "id": 1,
            "name": "崩坏：星穹铁道",
            "subject_type": 4
          },
          "avatar": "https://cdn.example.com/characters/huohuo.jpg",
          "gender": "female"
        }
      ],
      "category": {
        "id": 2,
        "name": "立牌"
      },
      "theme": {
        "id": 1,
        "name": "夏日主题",
        "description": "2024年夏季限定主题",
        "created_at": "2024-06-01T00:00:00Z"
      },
      "location_path": "卧室/书桌左侧柜子/第一层",
      "main_photo": "https://cdn.example.com/goods/main/xxx.jpg",
      "status": "in_cabinet",
      "quantity": 1
    }
  ]
}
```

**中间页示例**（例如第 2 页）：

```json
{
  "count": 45,
  "page": 2,
  "page_size": 18,
  "next": 3,
  "previous": 1,
  "results": [...]
}
```

**最后一页示例**（例如第 3 页）：

```json
{
  "count": 45,
  "page": 3,
  "page_size": 18,
  "next": null,
  "previous": 2,
  "results": [...]
}
```

**分页字段说明**：
- `count`：总记录数（整数）。
- `page`：当前页码（整数，从 1 开始）。
- `page_size`：每页数量（整数，默认 18，最大 100）。
- `next`：下一页页码（整数），如果没有下一页则为 `null`。
- `previous`：上一页页码（整数），如果没有上一页则为 `null`。
- `results`：当前页的数据列表（数组）。

**数据字段说明**：
- `id`：谷子 UUID，后续详情/编辑都用此 ID。
- `user`：谷子所属用户（对象，包含 `id` 和 `username`）。
- `ip` / `characters` / `category`：已展开为简单对象，避免前端再二次请求。`characters` 为数组，可包含多个角色。
- `location_path`：人类可读的完整路径（前端直接展示即可）。
- `main_photo`：主图 URL，可直接用作列表缩略图（后续可以替换为缩略图 URL）。

**使用示例**：
- 获取第一页（默认每页 18 条）：`GET /api/goods/`
- 获取第二页：`GET /api/goods/?page=2`
- 自定义每页数量：`GET /api/goods/?page=1&page_size=50`
- 组合筛选和分页：`GET /api/goods/?ip=1&character=5&page=2&page_size=30`
- 按 IP 分组显示：`GET /api/goods/?group_by=ip`（同一 IP 的谷子会聚集在一起）
- 按角色分组并分页：`GET /api/goods/?group_by=character&page=1&page_size=20`

#### 响应示例（使用 group_by 参数）

当使用 `group_by` 参数时，**响应格式与普通列表完全相同**，只是 `results` 数组中的谷子按分组字段排序，同一分组的谷子会聚集在一起。

**按 IP 作品分组示例**：

```http
GET /api/goods/?group_by=ip&page=1&page_size=20
```

```json
{
  "count": 45,
  "page": 1,
  "page_size": 20,
  "next": 2,
  "previous": null,
  "results": [
    {
      "id": "e4c1cb33-5cd3-4f94-bfc7-9de0b99f5a10",
      "name": "流萤花火双人立牌",
      "user": {
        "id": 1,
        "username": "test1"
      },
      "ip": {
        "id": 1,
        "name": "崩坏：星穹铁道",
        "subject_type": 4
      },
      "characters": [...],
      "category": {...},
      "theme": null,
      "location_path": "卧室/书桌左侧柜子/第一层",
      "main_photo": "https://cdn.example.com/goods/main/xxx.jpg",
      "status": "in_cabinet",
      "quantity": 1
    },
    {
      "id": "a1b2c3d4-...",
      "name": "流萤立牌",
      "ip": {
        "id": 1,
        "name": "崩坏：星穹铁道",  // 同一个 IP，聚集在一起
        "subject_type": 4
      },
      "characters": [...],
      "category": {...},
      "theme": null,
      "location_path": "卧室/书桌左侧柜子/第二层",
      "main_photo": "https://cdn.example.com/goods/main/yyy.jpg",
      "status": "in_cabinet",
      "quantity": 1
    },
    {
      "id": "x9y8z7w6-...",
      "name": "派蒙挂件",
      "ip": {
        "id": 2,
        "name": "原神",  // 另一个 IP 的谷子开始
        "subject_type": 4
      },
      "characters": [...],
      "category": {...},
      "theme": null,
      "location_path": "卧室/书桌右侧柜子/第一层",
      "main_photo": "https://cdn.example.com/goods/main/zzz.jpg",
      "status": "in_cabinet",
      "quantity": 1
    }
  ]
}
```

**按角色分组示例**：

```http
GET /api/goods/?group_by=character&page=1&page_size=20
```

响应格式相同，只是 `results` 中的谷子按角色 ID 排序，同一角色的谷子会聚集在一起。

**按品类分组示例**：

```http
GET /api/goods/?group_by=category&page=1&page_size=20
```

响应格式相同，只是 `results` 中的谷子按品类 ID 排序，同一品类的谷子会聚集在一起。

**按主题分组示例**：

```http
GET /api/goods/?group_by=theme&page=1&page_size=20
```

响应格式相同，只是 `results` 中的谷子按主题 ID 排序，同一主题的谷子会聚集在一起。

**使用 group_by 的注意事项**：
- 响应格式与普通列表**完全相同**，使用 `results` 字段，包含标准的分页字段（`count`、`page`、`page_size`、`next`、`previous`）。
- 唯一的区别是：`results` 数组中的谷子按分组字段排序，同一分组的谷子会聚集在一起显示。
- **排序规则**：按该分组下最新谷子的创建时间倒序排列。例如：
  - 按主题分组时，最近有新谷子添加的主题会排在前面
  - 按 IP 分组时，最近有新谷子添加的 IP 会排在前面
  - 这样即使是很早创建的主题/IP，只要最近添加了新谷子，就会排在前面
- 分页逻辑与普通列表相同：`page_size=20` 表示每页显示 20 个谷子（不是 20 个分组）。
- 按角色分组时，由于谷子可以关联多个角色，排序以第一个角色为准。
- 可以结合其他过滤参数使用，例如：`/api/goods/?ip=1&group_by=character` 表示筛选星铁的谷子并按角色分组排序。
- 前端可以使用相同的列表渲染逻辑，无需特殊处理，只是谷子的排列顺序不同。

---

### 4.2 谷子详情

- **URL**：`GET /api/goods/{id}/`
- **说明**：返回单个谷子的完整信息 + 所有补充图片。

#### 路径参数

| 参数名 | 类型 | 说明            |
| ------ | ---- | --------------- |
| `id`   | UUID | 谷子主键 `id`   |

#### 响应示例

```json
{
  "id": "e4c1cb33-5cd3-4f94-bfc7-9de0b99f5a10",
  "name": "流萤花火双人立牌",
  "user": {
    "id": 1,
    "username": "test1"
  },
  "ip": {
    "id": 1,
    "name": "崩坏：星穹铁道",
    "subject_type": 4
  },
  "characters": [
    {
      "id": 5,
      "name": "流萤",
      "ip": {
        "id": 1,
        "name": "崩坏：星穹铁道",
        "subject_type": 4
      },
      "avatar": null,
      "gender": "female"
    },
    {
      "id": 6,
      "name": "花火",
      "ip": {
        "id": 1,
        "name": "崩坏：星穹铁道",
        "subject_type": 4
      },
      "avatar": "https://cdn.example.com/characters/huohuo.jpg",
      "gender": "female"
    }
  ],
  "category": {
    "id": 2,
    "name": "立牌",
    "parent": 1,
    "path_name": "周边/立牌",
    "color_tag": "#FFC300",
    "order": 10
  },
  "theme": {
    "id": 1,
    "name": "夏日主题",
    "description": "2024年夏季限定主题",
    "created_at": "2024-06-01T00:00:00Z"
  },
  "location_path": "卧室/书桌左侧柜子/第一层",
  "location": 3,
  "main_photo": "https://cdn.example.com/goods/main/xxx.jpg",
  "quantity": 1,
  "price": "89.00",
  "purchase_date": "2024-09-20",
  "is_official": true,
  "shop_platform": "taobao",
  "shop_name": "miHoYo官方旗舰店",
  "shop_url": "https://shop.mihoyo.com/item/1",
  "status": "in_cabinet",
  "notes": "B站谷子团，板子有轻微划痕",
  "created_at": "2024-09-21T10:00:00Z",
  "updated_at": "2024-09-21T10:00:00Z",
  "additional_photos": [
    {
      "id": 1,
      "image": "https://cdn.example.com/goods/extra/back_detail.jpg",
      "label": "背板细节",
      "order": 1
    },
    {
      "id": 2,
      "image": "https://cdn.example.com/goods/extra/defect.jpg",
      "label": "瑕疵点",
      "order": 2
    }
  ]
}
```

**字段说明补充**：
- `characters`：关联角色数组，可包含多个角色，例如双人立牌可同时关联流萤和花火。
- `theme`：主题信息（可选），如果谷子关联了主题，则显示主题的详细信息；如果未关联主题，则为 `null`。
- `location`：位置节点 ID，可用于前端联动高亮位置树。
- `additional_photos`：补充图片数组，适合做详情页图片画廊。

---

### 4.3 新建 / 编辑谷子（主数据 JSON，主图单独上传）

> 说明：新建谷子时后端会按「用户 + IP + 角色集合 + 名称 + 入手日期 + 单价」检测可能重复。默认（`merge_strategy=auto`）若检测到候选则返回 **409** 及候选列表，由前端弹窗让用户选择「合并」或「新建」。主数据与主图分开：先提交 JSON 创建谷子，再单独上传主图。

- **URL**：`POST /api/goods/`（仅主数据，JSON）
- **URL**：`PUT /api/goods/{id}/`（主数据更新，JSON）
- **URL**：`PATCH /api/goods/{id}/`（主数据部分更新，JSON）

#### POST 请求体示例（JSON）

```json
{
  "name": "流萤花火双人立牌",
  "ip_id": 1,
  "character_ids": [5, 6],
  "category_id": 1,
  "theme_id": 1,
  "location": 3,
  "merge_strategy": "auto",
  "quantity": 1,
  "price": "89.00",
  "purchase_date": "2024-09-20",
  "is_official": true,
  "shop_platform": "taobao",
  "shop_name": "miHoYo官方旗舰店",
  "shop_url": "https://shop.mihoyo.com/item/1",
  "status": "in_cabinet",
  "notes": "线下展会购入"
}
```

说明：
- `character_ids`：角色ID数组，可包含多个角色，例如 `[5, 6]` 表示同时关联流萤（ID: 5）和花火（ID: 6）。
- `theme_id`：主题ID（可选），例如 `1` 表示"夏日主题"。不传或传 `null` 表示不关联主题。
- `status`：支持 `draft` 草稿保存。传 `status=draft` 时：
  - 创建时可暂不传 `character_ids`（`ip_id` 与 `category_id` 仍必填）。
  - 不触发重复检测与 409 冲突流程，直接保存。
  - 返回体会包含 `saved_as_draft: true`。
  - 后续可通过 `PATCH /api/goods/{id}/` 补齐字段并把 `status` 改为非 `draft`（发布）；发布时会执行正式必填校验。
- **`merge_strategy`**（可选，默认 `"auto"`）：
  - `auto`：检测到可能重复时返回 **409 Conflict**，body 含 `code: "goods_duplicate"` 与 `candidates` 列表；前端可弹窗让用户选择「合并到该条」或「仍然新建」。
  - `new`：不检测重复，始终新建一条，返回 201。
  - `merge`：若存在唯一候选则合并（仅将请求的 `quantity` 累加到该条）；若有多条候选则必须传 `merge_target_id` 指定要合并到的谷子 ID。
- **`merge_target_id`**（可选）：当 `merge_strategy=merge` 且候选多于一条时必填，为要合并到的目标谷子 UUID。
- 主图 `main_photo` 不在此接口上传；请使用下方 `upload-main-photo`。

**响应**：
- **201 Created**：新建成功，返回完整详情（同 4.2）。
- **201 Created + `saved_as_draft=true`**：草稿保存成功（当 `status=draft`）。
- **200 OK**：合并成功（仅当 `merge_strategy=merge` 且命中候选时），body 含 `merged: true` 及合并后的谷子详情。
- **409 Conflict**：检测到可能重复且 `merge_strategy=auto`，body 示例：
  ```json
  {
    "detail": "检测到可能重复的谷子，请选择合并或新建",
    "code": "goods_duplicate",
    "candidates": [
      {
        "id": "uuid",
        "name": "...",
        "quantity": 2,
        "ip": {...},
        "characters": [...],
        "purchase_date": "...",
        "price": "...",
        "created_at": "...",
        "main_photo_url": "https://example.com/media/goods/main/xxx.jpg"
      }
    ]
  }
  ```
  `candidates` 中每项包含 `main_photo_url`（重复谷子的主图绝对 URL，无主图时为 `null`），便于前端展示缩略图。前端收到后可用 `candidates` 展示列表，用户选择「合并」则带 `merge_strategy: "merge"` 与 `merge_target_id` 重发请求；选择「新建」则带 `merge_strategy: "new"` 重发。

**输入时提示**：在名称/IP 输入时可调用 `GET /api/goods/?search=xxx` 展示已有类似谷子，减少误建重复。

#### 4.3.1 主图上传 / 更新接口

- **URL**：`POST /api/goods/{id}/upload-main-photo/`
- **请求方式**：`multipart/form-data`
- **字段**：`main_photo`（文件，必填）
- **说明**：独立上传或更新主图，后台会自动压缩到约 300KB 以下（若需要）。

示例（form-data）：

```
main_photo: <file>
```

响应：返回更新后的谷子详情（同 4.2）。

#### 4.3.2 附加图片上传 / 更新接口

- **URL**：`POST /api/goods/{id}/upload-additional-photos/`
- **请求方式**：`multipart/form-data`
- **字段**：
  - `additional_photos`（文件数组，可选）：可一次上传多张图片
  - `photo_ids`（整数数组，可选）：图片ID数组，用于更新已有图片
  - `label`（字符串，可选）：为本次上传的所有图片添加统一标签，例如："背板细节"、"瑕疵点"等
  - `client_upload_id`（字符串，可选）：客户端幂等键；同一谷子重复提交相同键不会重复创建图片

**使用场景**：

1. **创建新图片**：只提供 `additional_photos`（不提供 `photo_ids`）
2. **更新图片和标签**：同时提供 `additional_photos` 和 `photo_ids`（数量必须一致）
3. **只更新标签**：只提供 `photo_ids` 和 `label`（不提供 `additional_photos`）

**说明**：
- 至少需要提供 `additional_photos` 或 `photo_ids` 之一
- 如果同时提供 `photo_ids` 和 `additional_photos`，数量必须一致
- 后台会自动压缩每张图片到约 300KB 以下（若需要）
- 如果提供了 `label`，则本次操作的所有图片都会使用该标签
- 如果不提供 `label`，则图片标签会被设置为空（更新模式下）
- 新上传图片会追加到当前谷子的附件图片末尾，并返回连续递增的 `order`

##### 场景1：创建新图片（form-data，上传多张图片）

```
additional_photos: <file1>
additional_photos: <file2>
additional_photos: <file3>
label: "背板细节"
```

或者只上传单张图片：

```
additional_photos: <file>
label: "瑕疵点"
```

##### 场景2：更新图片和标签（form-data）

假设已有图片的 ID 为 10、11、12，要更新这些图片：

```
additional_photos: <new_file1>
additional_photos: <new_file2>
additional_photos: <new_file3>
photo_ids: 10
photo_ids: 11
photo_ids: 12
label: "更新后的标签"
```

**注意**：
- `photo_ids` 数组中的每个 ID 必须对应 `additional_photos` 数组中相同位置的图片文件
- 例如：`photo_ids[0]` 对应 `additional_photos[0]`，`photo_ids[1]` 对应 `additional_photos[1]`，以此类推
- 如果提供的 `photo_id` 不存在或不属于该谷子，会返回错误

##### 场景3：只更新标签（form-data）

假设已有图片的 ID 为 10、11、12，只想更新这些图片的标签，不修改图片文件：

```
photo_ids: 10
photo_ids: 11
photo_ids: 12
label: "新的标签"
```

或者清空标签（不提供 label 或提供空字符串）：

```
photo_ids: 10
photo_ids: 11
```

**注意**：
- 只更新标签时，不需要提供 `additional_photos` 文件
- 如果提供了 `label`，所有指定的图片都会更新为该标签
- 如果不提供 `label` 或提供空字符串，标签会被清空

响应：返回更新后的谷子详情（同 4.2），并额外包含：

- `created_photo_ids`：本次请求创建或命中的图片 ID 数组，供前端准确绑定重试后的图片记录。

#### 4.3.3 附件图片重排接口

- **URL**：`POST /api/goods/{id}/additional-photos/reorder/`
- **请求方式**：`application/json`
- **请求体**：

```json
{
  "photo_ids": [3, 1, 2]
}
```

- `photo_ids` 必须是整数数组，不能包含重复 ID。
- 该数组必须完整包含当前谷子的全部附件图片；缺失、外来或重复 ID 会返回 `400 Bad Request`，且不会部分更新。
- 成功后会按数组顺序写入 `order = 1..n`，并返回排序后的完整谷子详情（同 4.2）。

#### 4.3.4 删除附加图片接口

支持两种删除方式：删除单张图片或批量删除多张图片。

##### 方式1：删除单张附加图片

- **URL**：`DELETE /api/goods/{id}/additional-photos/{photo_id}/`
- **说明**：删除指定ID的附加图片
- **参数**：
  - `{id}`：谷子ID（路径参数）
  - `{photo_id}`：附加图片ID（路径参数）

**示例**：

删除 ID 为 10 的附加图片：
```
DELETE /api/goods/abc123/additional-photos/10/
```

**响应**：
- 成功：返回更新后的谷子详情（同 4.2），包含所有附加图片信息
- 失败：`404 Not Found`（图片不存在或不属于该谷子）

##### 方式2：批量删除附加图片

- **URL**：`DELETE /api/goods/{id}/additional-photos/?photo_ids=10,11,12`
- **说明**：批量删除多张附加图片
- **查询参数**：
  - `photo_ids`（字符串，必填）：多个图片ID，用逗号分隔

**示例**：

批量删除 ID 为 10、11、12 的附加图片：
```
DELETE /api/goods/abc123/additional-photos/?photo_ids=10,11,12
```

**响应**：
- 成功：返回更新后的谷子详情（同 4.2），包含所有附加图片信息
- 失败：
  - `400 Bad Request`：如果某些图片ID不存在或不属于该谷子，会返回错误信息
  - `400 Bad Request`：如果 `photo_ids` 参数格式错误

**注意**：
- 批量删除时，如果提供的图片ID中有任何一个不存在或不属于该谷子，整个操作会失败并返回错误
- 删除图片后，存储中的图片文件会根据 Django 的配置自动处理（如果配置了信号处理器）

### 4.4 删除谷子

- **URL**：`DELETE /api/goods/{id}/`
- **说明**：删除指定谷子。关联的补充图片 `GuziImage` 会因外键级联一并删除；若需物理删除存储中的图片，请根据存储后端自行处理。
- **响应**：
  - 成功：`204 No Content`
  - 失败：`404 Not Found`（ID 不存在）

---

### 4.5 谷子排序移动

- **URL**：`POST /api/goods/{id}/move/`
- **说明**：
  - 用于前端拖拽排序场景，实现“将谷子 A 移动到谷子 B 的前面/后面”。
  - 该接口支持跨页排序（只需提供目标位置的锚点 ID 即可），且仅需传输极少量数据，性能高效。

#### 路径参数

| 参数名 | 类型 | 说明            |
| ------ | ---- | --------------- |
| `id`   | UUID | 被移动的谷子 ID |

#### 请求体（JSON）

```json
{
  "anchor_id": "a1b2c3d4-...",
  "position": "before"
}
```

字段说明：

| 字段名      | 类型   | 必填 | 说明                                     |
| ----------- | ------ | ---- | ---------------------------------------- |
| `anchor_id` | UUID   | 是   | 锚点谷子 ID（即参考物）                  |
| `position`  | string | 是   | 移动方向：`before`（之前）/ `after`（之后） |

#### 逻辑示例

假设列表顺序为：A(order=10) -> B(order=20) -> C(order=30)。

操作：将 C 移动到 A 之前。  
请求：`POST /api/goods/{C_ID}/move/`，Body: `{"anchor_id": "{A_ID}", "position": "before"}`

结果：
- A 及后续元素自动后移：A(11), B(21)
- C 插入目标位置：C(10)
- 新顺序：C -> A -> B

操作：将 A 移动到 B 之后。  
请求：`POST /api/goods/{A_ID}/move/`，Body: `{"anchor_id": "{B_ID}", "position": "after"}`

结果（示意）：
- 目标位置为 \(B.order + 1 = 21\)（若发生碰撞，后续元素会自动 +1）
- 实际数据库会执行类似：`UPDATE goods SET order = order + 1 WHERE order >= 21`
- A 更新为 21
- 新顺序：B -> A（注：具体数值取决于数据库当前状态，但相对顺序保证正确）

#### 响应示例

```json
{
  "detail": "排序更新成功",
  "id": "e4c1cb33-5cd3-4f94-bfc7-9de0b99f5a10",
  "new_order": 105
}
```

---

### 4.6 相似谷子随机展示

- **URL**：`GET /api/goods/similar-random/`
- **说明**：
  - 返回按相似度智能分组的谷子列表，而非完全随机展示。
  - 通过元数据与主图指纹融合评分，将相似的谷子整理在一起。
  - 复用“拍图识谷子”的 DINOv2 384 维向量和 pHash，不保存查询图片。
  - 提供更好的浏览体验，帮助用户发现相关的谷子。
  - 响应格式与标准列表接口（4.1）完全相同，支持分页和所有过滤器。

#### 相似度算法说明

默认总分 100 分，其中元数据占 75 分、主图指纹占 25 分。图片权重可通过
`GOODS_SIMILAR_IMAGE_WEIGHT` 调整（范围 0～100）。

| 维度 | 权重 | 说明 |
| ---- | ---- | ---- |
| 主图指纹 | 25分 | 384维余弦相似度映射到0～25分；pHash 距离不超过同款阈值时按满分计 |
| IP匹配 | 22.5分 | 相同IP得满分，相同作品类型得约7.425分 |
| 角色重叠 | 17.25分 | `共享角色数 / 总角色数 × 17.25` |
| 品类层级 | 13.5分 | 相同叶子品类13.5分，相同父级8.1分，相同祖父级4.05分 |
| 主题匹配 | 11.25分 | 相同主题得11.25分 |
| 价格区间 | 6分 | 价格差异≤10%得6分，≤25%得3.75分，≤50%得2.25分 |
| 入手日期 | 4.5分 | 相差≤30天得4.5分，≤90天得约3.195分，≤180天得约1.935分 |

一方或双方没有可用主图指纹时，图片维度不计分，元数据按原始 100 分范围重新归一化，
避免仅因缺少指纹而被额外降权。

**分组策略**：
1. 从不同IP中选择种子谷子（确保多样性）
2. 为每个种子找到融合分≥40分的谷子组成分组
3. pHash 同款命中的候选不受40分限制，并优先进入分组
4. 按种子IP轮询交错不同分组

#### 查询参数（全部可选）

**所有标准过滤器**（与 4.1 完全相同）：

| 参数名        | 类型   | 说明                                                                                          |
| ------------- | ------ | --------------------------------------------------------------------------------------------- |
| `ip`          | int    | IP ID，精确过滤                                                                               |
| `character`   | int    | 单个角色 ID，匹配包含该角色的谷子                                                             |
| `category`    | int    | 树形品类筛选：传任意层级品类 ID，自动包含其所有子品类                                        |
| `theme`       | int    | 主题 ID，精确过滤                                                                             |
| `status`      | string | 单状态过滤：`draft` / `in_cabinet` / `outdoor` / `sold`                                     |
| `status__in`  | string | 多状态过滤，逗号分隔，如：`in_cabinet,sold`                                                 |
| `is_official` | bool   | 是否官谷：`true`=只看官谷，`false`=只看非官谷                                                 |
| `has_main_photo` | bool | 主图筛选：`true`=只看有主图，`false`=只看无主图                                                |
| `location`    | int    | 位置节点 ID，过滤收纳在某一具体节点下的谷子                                                 |
| `search`      | string | 轻量搜索：在 `Goods.name`、`IP.name`、`IPKeyword.value`、`Character.name` 上匹配             |
| `page`        | int    | 分页页码，从 1 开始                                                                           |
| `page_size`   | int    | 每页数量，默认 18 条，最大 100 条                                                             |

**相似度专用参数**：

| 参数名          | 类型   | 说明                                                                                          |
| --------------- | ------ | --------------------------------------------------------------------------------------------- |
| `seed_strategy` | string | 种子选择策略，默认 `diverse`：<br>- `diverse`：多样化选择（从不同IP中选择，默认）<br>- `popular`：从热门IP中选择<br>- `recent`：从最近添加的谷子中选择 |

#### 响应示例

响应格式与标准列表接口（4.1）完全相同：

```json
{
  "count": 156,
  "page": 1,
  "page_size": 18,
  "next": 2,
  "previous": null,
  "results": [
    {
      "id": "e4c1cb33-5cd3-4f94-bfc7-9de0b99f5a10",
      "name": "流萤立牌",
      "ip": {
        "id": 1,
        "name": "崩坏：星穹铁道",
        "subject_type": 4
      },
      "characters": [
        {
          "id": 5,
          "name": "流萤",
          "ip": {
            "id": 1,
            "name": "崩坏：星穹铁道",
            "subject_type": 4
          },
          "avatar": null,
          "gender": "female"
        }
      ],
      "category": {
        "id": 2,
        "name": "立牌"
      },
      "theme": {
        "id": 1,
        "name": "夏日主题",
        "description": "2024年夏季限定主题",
        "created_at": "2024-06-01T00:00:00Z"
      },
      "location_path": "卧室/书桌左侧柜子/第一层",
      "main_photo": "https://cdn.example.com/goods/main/xxx.jpg",
      "status": "in_cabinet",
      "quantity": 1,
      "is_official": true,
      "order": 0
    }
  ]
}
```

#### 使用场景

1. **发现页/推荐页**：展示相关谷子，帮助用户发现收藏中的关联内容
2. **浏览模式**：提供比完全随机更有意义的浏览体验
3. **组合筛选**：结合过滤器使用，例如：
   - `/api/goods/similar-random/?ip=1&seed_strategy=popular` - 查看某个IP下按热度分组的谷子
   - `/api/goods/similar-random/?status=in_cabinet&seed_strategy=recent` - 查看在馆谷子按最近添加分组

#### 性能说明

- 首次请求会计算相似度排序（<100个谷子约100ms，100-500个约500ms）
- 完整排序结果最长缓存5分钟，排序时间窗口为2分钟；相邻页复用同一排序
- 18条及以下也使用相同的元数据与主图融合算法

#### 与标准列表接口的区别

| 特性 | 标准列表（4.1） | 相似随机（4.6） |
| ---- | --------------- | --------------- |
| 排序方式 | 按 `order` 和 `created_at` 排序 | 按相似度智能分组 |
| 适用场景 | 精确查找、管理 | 发现、浏览 |
| 性能 | 极快（直接数据库排序） | 首次较慢（需计算），后续快（缓存） |
| 过滤器 | 完全支持 | 完全支持 |
| 分页 | 标准分页 | 标准分页（基于缓存排序） |

---

### 4.7 谷子统计图表数据（Dashboard）

- **URL**：`GET /api/goods/stats/`
- **说明**：
  - 为前端**统计看板 / 图表页**提供一次性汇总数据，适合用于：
    - 概览卡片（资产数量、金额、数据质量）
    - 饼图 / 柱状图（状态、官谷/同人、作品类型、品类/IP/角色/位置 TopN）
    - 折线 / 面积图（入手趋势、录入趋势）
  - **完全复用** `GET /api/goods/` 的过滤与搜索逻辑（包括树形品类、树形位置），因此：
    - 列表页与统计页的筛选条件可以共用一套 UI（只需切路由或切 Tab）
    - 前端只需把当前筛选条件原样拼到 `/api/goods/stats/` 上即可

#### 查询参数

> 所有参数均为**可选**，未传时按全量数据统计。

- **与列表接口共用的筛选 / 搜索参数**（语义与 4.1 完全一致）：

| 参数名        | 类型   | 说明                                                                                          |
| ------------- | ------ | --------------------------------------------------------------------------------------------- |
| `ip`          | int    | IP ID，精确过滤                                                                               |
| `character`   | int    | 单个角色 ID，匹配**包含该角色**的所有谷子                                                     |
| `category`    | int    | 树形品类筛选：传任意层级品类 ID，自动包含其所有子品类                                        |
| `theme`       | int    | 主题 ID                                                                                       |
| `status`      | string | 单状态过滤：`draft` / `in_cabinet` / `outdoor` / `sold`                                     |
| `status__in`  | string | 多状态过滤，逗号分隔，如：`in_cabinet,sold`                                                 |
| `is_official` | bool   | 是否官谷：`true`=只看官谷，`false`=只看非官谷                                                 |
| `has_main_photo` | bool | 主图筛选：`true`=只看有主图，`false`=只看无主图                                                |
| `location`    | int    | 树形位置筛选：节点 ID，自动包含该节点及其所有子节点                                          |
| `search`      | string | 轻量搜索：在 `Goods.name`、`IP.name`、`IPKeyword.value`、`Character.name` 上匹配              |

- **统计专用参数**：

| 参数名           | 类型   | 说明                                                                                                       |
| ---------------- | ------ | ---------------------------------------------------------------------------------------------------------- |
| `top`            | int    | TopN 数量（默认 `10`，最小 1，最大 50），影响：品类/IP/角色/位置 Top 列表的长度                           |
| `group_by`       | string | 趋势时间粒度：`month`（默认）、`week`、`day`。影响 `trends.purchase_date` 和 `trends.created_at` 的 bucket |
| `purchase_start` | date   | 按入手日期下界（含），格式 `YYYY-MM-DD`                                                                   |
| `purchase_end`   | date   | 按入手日期上界（含），格式 `YYYY-MM-DD`                                                                   |
| `created_start`  | date   | 按创建时间下界（含），格式 `YYYY-MM-DD`                                                                   |
| `created_end`    | date   | 按创建时间上界（含），格式 `YYYY-MM-DD`                                                                   |

> 建议用法示例：
>
> - 「只看星铁 IP + 流萤相关 + 在馆 / 已售出，按月统计最近一年的入手情况」：
>   - `/api/goods/stats/?ip=1&character=5&status__in=in_cabinet,sold&group_by=month&purchase_start=2024-01-01`
> - 「只看官谷，观察不同作品类型的占比 + 各 IP Top10」：
>   - `/api/goods/stats/?is_official=true&top=10`

#### 响应结构总览

```json
{
  "meta": { ... },
  "overview": { ... },
  "distributions": { ... },
  "trends": { ... }
}
```

- `meta`：本次统计的**元信息**（如传入的 top / group_by / 时间范围）
- `overview`：概览卡片数据（数量、金额、数据质量）
- `distributions`：各类分布/TopN（适合饼图 / 柱状图 / 条形图）
- `trends`：时间维度趋势（适合折线图 / 面积图）

#### 字段详情

##### 1）`meta` 元信息

```json
{
  "top": 10,
  "group_by": "month",
  "purchase_start": "2024-01-01",
  "purchase_end": null,
  "created_start": null,
  "created_end": null
}
```

说明：
- `top`：当前生效的 TopN 数量（后端已做 1~50 之间的裁剪）
- `group_by`：时间粒度，取值：`month` / `week` / `day`
- 其余字段为时间范围，未传则为 `null`

##### 2）`overview` 概览卡片（适合做上方统计卡）

```json
{
  "goods_count": 120,
  "quantity_sum": 180,
  "value_sum": "10240.50",
  "with_price_count": 100,
  "missing_price_count": 20,
  "with_purchase_date_count": 110,
  "missing_purchase_date_count": 10,
  "with_location_count": 95,
  "missing_location_count": 25,
  "with_main_photo_count": 115,
  "missing_main_photo_count": 5
}
```

推荐前端用法：
- 资产规模类卡片：
  - 「总件数」：`goods_count`
  - 「总数量」：`quantity_sum`
  - 「估算总金额」：`value_sum`（`quantity * price` 汇总，price 为空按 0 处理）
- 数据质量类卡片/进度条：
  - 价格填写率：`with_price_count / goods_count`
  - 入手日期填写率：`with_purchase_date_count / goods_count`
  - 位置填写率：`with_location_count / goods_count`
  - 主图填写率：`with_main_photo_count / goods_count`

##### 3）`distributions` 各类分布 / TopN

结构示例：

```json
{
  "status": [
    {
      "status": "in_cabinet",
      "label": "在馆",
      "goods_count": 80,
      "quantity_sum": 120
    },
    {
      "status": "sold",
      "label": "已售出",
      "goods_count": 20,
      "quantity_sum": 30
    }
  ],
  "is_official": [
    {
      "is_official": true,
      "label": "官谷",
      "goods_count": 90,
      "quantity_sum": 130
    },
    {
      "is_official": false,
      "label": "同人/非官谷",
      "goods_count": 30,
      "quantity_sum": 50
    }
  ],
  "ip_subject_type": [
    {
      "ip__subject_type": 4,
      "label": "游戏",
      "goods_count": 70,
      "quantity_sum": 100
    }
  ],
  "category_top": [
    {
      "category_id": 2,
      "category__name": "立牌",
      "category__path_name": "周边/立牌",
      "category__color_tag": "#FFC300",
      "goods_count": 40,
      "quantity_sum": 60,
      "value_sum": "3500.00"
    }
  ],
  "ip_top": [
    {
      "ip_id": 1,
      "ip__name": "崩坏：星穹铁道",
      "ip__subject_type": 4,
      "subject_type_label": "游戏",
      "goods_count": 50,
      "quantity_sum": 80,
      "value_sum": "5200.00"
    }
  ],
  "character_top": [
    {
      "characters__id": 5,
      "characters__name": "流萤",
      "characters__ip__id": 1,
      "characters__ip__name": "崩坏：星穹铁道",
      "goods_count": 25,
      "quantity_sum": 35,
      "value_sum": "1800.00"
    }
  ],
  "location_top": [
    {
      "location_id": 3,
      "location__name": "第一层",
      "location__path_name": "卧室/书桌左侧柜子/第一层",
      "goods_count": 30,
      "quantity_sum": 45,
      "value_sum": "2600.00"
    }
  ]
}
```

前端图表建议：
- `status`：
  - 饼图：不同状态的占比（使用 `label` + `goods_count`）
  - 条形图：状态 vs `quantity_sum`
- `is_official`：
  - 饼图：官谷 vs 同人占比
- `ip_subject_type`：
  - 饼图/柱状图：作品类型结构（动画/游戏/三次元…）
- `category_top` / `ip_top` / `character_top` / `location_top`：
  - 横向条形图 TopN：
    - x 轴：`goods_count` 或 `value_sum`
    - y 轴：名称（如 `category__path_name`、`ip__name`、`characters__name`、`location__path_name`）
  - 颜色：
    - 可直接使用 `category__color_tag` 渲染品类图表的主色

##### 4）`trends` 时间趋势

结构示例：

```json
{
  "purchase_date": [
    {
      "bucket": "2024-01-01",
      "goods_count": 5,
      "quantity_sum": 7,
      "value_sum": "420.00"
    },
    {
      "bucket": "2024-02-01",
      "goods_count": 8,
      "quantity_sum": 10,
      "value_sum": "680.00"
    }
  ],
  "created_at": [
    {
      "bucket": "2024-01-01",
      "goods_count": 10,
      "quantity_sum": 12
    }
  ]
}
```

说明：
- `bucket`：
  - 按 `group_by` 归并后的时间桶，已序列化为 ISO 字符串（`YYYY-MM-DD`）
  - `group_by=month` 时：通常为每月的第一天，例如 `2024-01-01`
  - `group_by=week` 时：起始日期（Django `TruncWeek` 的行为）
  - `group_by=day` 时：具体日期
- `purchase_date`：
  - 以**入手日期**为时间轴，更贴近真实购入节奏
  - 适合做「购入趋势 / 消费曲线」折线图（x=`bucket`，y=`value_sum` 或 `goods_count`）
- `created_at`：
  - 以**录入系统时间**为时间轴，适合观察录入节奏、补录高峰

前端图表建议：
- 折线图 / 面积图：
  - x 轴：`bucket`（配合日期格式化）
  - y 轴：可以叠加多条线：
    - 「件数」：`goods_count`
    - 「总数量」：`quantity_sum`
    - 「估算金额」：`value_sum`（仅 `purchase_date` 有）
- 可通过切换 `group_by=month|week|day` 做时间粒度切换（注意前端缓存，避免频繁请求）

#### 与列表接口的典型联动示例

1. 用户在列表页设置好筛选条件（IP/角色/品类/状态/位置等）。
2. 点击「统计看板」Tab：
   - 前端直接复用当前 querystring，将 `/api/goods/` 替换为 `/api/goods/stats/`。
   - 示例：列表页 URL 为  
     `/api/goods/?ip=1&character=5&category=2&status__in=in_cabinet,sold`  
     切换到统计页时请求：  
     `/api/goods/stats/?ip=1&character=5&category=2&status__in=in_cabinet,sold&group_by=month&top=10`
3. 使用上文 `overview` / `distributions` / `trends` 分别渲染：
   - 顶部统计卡片（总数/金额/数据质量）
   - 中间一行饼图/条形图（状态、官谷/同人、作品类型）
   - 下方多列 TopN 条形图（品类/IP/角色/位置）
   - 底部趋势折线图（`purchase_date` vs `value_sum`）

> 这样，前端可以在**不再额外设计后端接口**的前提下，完成大部分统计/图表需求。

---

### 4.8 图片品类形状分类

- **URL**：`POST /api/goods/classify-image/`
- **说明**：
  - 上传谷子图片，通过 OpenCV 主体轮廓检测自动识别品类形状（圆形/正方形/长方形/未知）。
  - 根据形状类型推荐匹配的品类列表，辅助快速录入。
  - 该接口有独立的速率限制（与列表检索共用 `goods_search` 作用域）。

#### 请求体（multipart/form-data）

| 字段名 | 类型 | 必填 | 说明 |
| ------ | ---- | ---- | ---- |
| `image` | file | 是 | 谷子图片，最大 10MB |

#### 响应示例（成功）

```json
{
  "shape_type": "round",
  "confidence": 0.85,
  "suggestions": [
    {
      "id": 42,
      "name": "徽章",
      "path_name": "徽章/吧唧",
      "shape_type": "round"
    }
  ]
}
```

**字段说明**：
- `shape_type`：检测到的形状类型，`"round"`（历史兼容值，表示圆形）、`"square"`（正方形）、`"rectangle"`（长方形）或 `"unknown"`（无法可靠判断）
- `confidence`：形状检测置信度（0~1）
- `suggestions`：按相关性评分排序的推荐品类列表（最多12个），包含品类 `id`、`name`、`path_name`、`shape_type`

**无法识别**：

图片格式有效但外轮廓不稳定时，接口返回 `200`，并使用 `unknown`，不会生成品类建议：

```json
{
  "shape_type": "unknown",
  "confidence": 0.42,
  "suggestions": [],
  "detail": "图片中没有足够稳定的单一主体轮廓，请手动选择品类"
}
```

图片格式非法或解码失败时，仍返回 `422`：

```json
{
  "shape_type": null,
  "confidence": 0.0,
  "suggestions": [],
  "detail": "未能识别图片中谷子的品类形状"
}
```

状态码：`422 Unprocessable Entity`

---

### 4.9 谷仓主图视觉匹配

- **URL**：`POST /api/goods/match-image/`
- **限流**：`20/minute`
- **说明**：上传一张谷子照片，仅与当前用户在馆/出街中的主图比较；查询图片不写入媒体目录。

#### 请求体（multipart/form-data）

| 字段名 | 类型 | 必填 | 说明 |
| ------ | ---- | ---- | ---- |
| `image` | file | 是 | JPG/PNG/WebP，最大 10MB、2000 万像素 |

#### 响应示例

```json
{
  "decision": "candidates",
  "match": null,
  "candidates": [
    {
      "goods": {
        "id": "e246a4b5-8c95-4b29-9f5d-67b268d2c079",
        "name": "流萤纪念吧唧",
        "main_photo": "/media/goods/main/example.jpg"
      },
      "score": 0.91,
      "confidence": "medium"
    }
  ],
  "attempt_id": "f9f8afb0-fbc2-4fb0-b5bf-34b7021a64ec",
  "algorithm_version": "dinov2-small-int8-v1"
}
```

`decision` 取值：

- `matched`：高置信同款，`match` 为主匹配结果。
- `candidates`：最多 3 个视觉候选，需要用户确认。
- `not_found`：没有达到候选阈值的结果。

#### 反馈接口

- **URL**：`POST /api/goods/match-feedback/`
- **请求体**：

```json
{
  "attempt_id": "f9f8afb0-fbc2-4fb0-b5bf-34b7021a64ec",
  "outcome": "confirmed",
  "goods_id": "e246a4b5-8c95-4b29-9f5d-67b268d2c079"
}
```

`outcome=confirmed` 时 `goods_id` 必填，且必须属于本次候选；`outcome=rejected` 表示候选均不匹配。反馈接口不接收或保存查询图片。

模型缺失或损坏时两个接口返回 `503 goods_image_match_unavailable`；图片无法解码时返回 `422 invalid_image`。

---

## 五、基础数据 API（CRUD 完整接口）

用于管理基础数据（IP作品、角色、品类）的完整 CRUD 接口。建议在应用启动时预加载列表数据并缓存到前端状态管理（Pinia/Vuex）。

> **鉴权说明**：本章节所有接口均需要登录，并在请求头携带 `Authorization: Bearer <access_token>`。

#### 官方 IP 与个人 IP（同一张表两种归属）

`IP.user` 为空的是**官方 IP**（管理员维护、全员可见只读）；非空的是**用户自建的个人 IP**。

> **管理员在前台没有特权**：个人域的保护对管理员同样生效——管理员只看到「官方 IP + 自己名下的个人 IP」，他人创建的个人 IP / 角色对他来说也是 `404`。运营需要总览或处置他人的个人 IP 时，用管理后台 `GET /api/admin/ips/`（含「归属用户」列，个人行只读）、Django admin 或 `purge_personal_ips` 命令；不要在前台接口上重新打开「管理员看全量」，否则前台 IP 页会变成半个管理后台。

| 动作 | 管理员 | 收藏者（collector） | 社团（club）/ 匿名 |
| --- | --- | --- | --- |
| 列表 / 详情 / 角色列表 | 官方 IP + **自己的**个人 IP | 官方 IP + **自己的**个人 IP | 403 |
| 创建 IP | 默认创建官方 IP；传 `is_personal=true` 可创建**归自己**的个人 IP | 创建自己的个人 IP（`is_personal` 被忽略） | 403 |
| 修改 / 删除 IP | 官方 IP + 自己的个人 IP（他人个人→404） | 仅自己的个人 IP（官方→403，他人个人→404） | 403 |
| 批量排序 `batch-update-order` | ✅（官方目录） | 403 | 403 |
| 批量补封面 `fetch-covers` | ✅（仅官方 IP） | 403 | 403 |
| 单人取封面 `fetch-cover` / BGM 预览与同步 | 官方 IP + 自己的个人 IP（个人 IP 需个人 Token）；`fetch-cover` 的前端入口已撤下，接口保留 | 仅自己的个人 IP，且需已配置个人 Bangumi Token | 403 |
| 从 Bangumi 导入（`/api/bgm/create-characters/`、`/api/bgm/search-characters/`） | ✅（只写官方 IP） | 403 | 403 |
| 创建 / 修改 / 删除角色 | 官方 IP + 自己的个人 IP 下的角色 | 仅自己的个人 IP 下的角色 | 403 |
| 品类 / 主题 | 读写 | 只读 | 403 |

> 他人的个人 IP 在列表与搜索里不出现，按 ID 直接请求返回 `404`（对管理员同样返回 `404` 而非 `403`，避免泄露存在性）。
> 服务端开关 `PERSONAL_IP_ENABLED=0` 时（T0 回滚），个人 IP 对所有人不可见，普通账号的写操作一律 `403`，数据仍保留。

### 5.1 IP作品 CRUD 接口

#### 5.1.1 获取IP作品列表

- **URL**：`GET /api/ips/`
- **说明**：获取IP作品列表，用于筛选器下拉选项。
  - 默认排序：先按 `order` 升序，其次按 `id` 升序（保证全序、稳定）。
  - **作用域**：所有角色一律返回「官方 IP + 自己的个人 IP」（管理员同样如此；他人个人 IP 走管理后台 `/api/admin/ips/`）。
  - 响应中 `user_id` 为空表示官方 IP，`is_personal=true` 表示个人 IP。

##### 查询参数（全部可选）

| 参数名 | 类型   | 说明                                    |
| ------ | ------ | --------------------------------------- |
| `name` | string | 按名称精确或模糊匹配（`exact` / `icontains`） |
| `subject_type` | int | 按作品类型精确匹配，例如：`4` 表示游戏类型 |
| `subject_type__in` | string | **多类型筛选**：逗号分隔的类型列表，如：`2,4` 表示动画或游戏类型 |
| `search` | string | 轻量搜索：在 `name`、`keywords__value` 上匹配 |

##### 响应示例

```json
[
  {
    "id": 1,
    "name": "崩坏：星穹铁道",
    "subject_type": 4,
    "order": 0,
    "keywords": [
      {
        "id": 1,
        "value": "星铁"
      },
      {
        "id": 2,
        "value": "崩铁"
      },
      {
        "id": 3,
        "value": "HSR"
      }
    ],
    "character_count": 5,
    "bgm_subject_id": 360097,
    "last_synced_at": "2026-11-01T10:00:00+08:00",
    "cover_image": "http://192.168.3.150:8000/media/ips/covers/9f1c2b7d4e5a6c8b.jpg",
    "cover_checked_at": "2026-11-14T21:30:00+08:00"
  },
  {
    "id": 2,
    "name": "原神",
    "subject_type": null,
    "order": 0,
    "keywords": [],
    "character_count": 3,
    "bgm_subject_id": null,
    "last_synced_at": null,
    "cover_image": null,
    "cover_checked_at": null
  }
]
```

**字段说明**：
- `id`：IP作品 ID，用于后续筛选参数。
- `name`：完整作品名。
- `subject_type`：作品类型，可选值：`1`=书籍, `2`=动画, `3`=音乐, `4`=游戏, `6`=三次元/特摄。可为 `null`。
- `order`：展示排序，越小越靠前（默认 `0`）。
- `keywords`：IP关键词/别名数组，每个关键词包含 `id` 和 `value` 字段。
- `character_count`：该IP下的角色数量（整数）。
- `cover_image`：作品封面的**绝对 URL**（指向本站后端的 `/media/ips/covers/`），可为 `null`（前端用作品首字占位）。图片由后端托管，与访问者能否访问 Bangumi CDN 无关。
- `cover_checked_at`：最近一次得出结论（命中/未命中）的封面解析时间，可为 `null`；前端据此避免重复请求，网络失败不会被记录。

**使用示例**：
- 筛选游戏类型的IP：`GET /api/ips/?subject_type=4`
- 筛选动画或游戏类型的IP：`GET /api/ips/?subject_type__in=2,4`
- 组合筛选：`GET /api/ips/?subject_type=4&name__icontains=星铁`

---

#### 5.1.2 获取IP作品详情

- **URL**：`GET /api/ips/{id}/`
- **说明**：获取单个IP作品的详细信息。

##### 路径参数

| 参数名 | 类型 | 说明            |
| ------ | ---- | --------------- |
| `id`   | int  | IP作品主键 `id` |

##### 响应示例

```json
{
  "id": 1,
  "name": "崩坏：星穹铁道",
  "subject_type": 4,
  "order": 0,
  "keywords": [
    {
      "id": 1,
      "value": "星铁"
    },
    {
      "id": 2,
      "value": "崩铁"
    },
    {
      "id": 3,
      "value": "HSR"
    }
  ],
  "character_count": 5
}
```

**字段说明**：
- `id`：IP作品 ID。
- `name`：完整作品名。
- `subject_type`：作品类型，可选值：`1`=书籍, `2`=动画, `3`=音乐, `4`=游戏, `6`=三次元/特摄。可为 `null`。
- `order`：展示排序，越小越靠前（默认 `0`）。
- `keywords`：IP关键词/别名数组，每个关键词包含 `id` 和 `value` 字段。
- `character_count`：该IP下的角色数量（整数）。

---

#### 5.1.3 创建IP作品

- **URL**：`POST /api/ips/`
- **说明**：创建新的IP作品。

##### 请求体（JSON）

```json
{
  "name": "崩坏：星穹铁道",
  "subject_type": 4,
  "order": 0,
  "keywords": ["星铁", "崩铁", "HSR"]
}
```

##### 字段说明

| 字段名         | 类型           | 必填 | 说明                                                                 |
| -------------- | -------------- | ---- | -------------------------------------------------------------------- |
| `name`         | string         | 是   | 作品名，必须唯一，最大长度100字符                                    |
| `subject_type` | integer        | 否   | 作品类型：`1`=书籍, `2`=动画, `3`=音乐, `4`=游戏, `6`=三次元/特摄。可为 `null` |
| `order`        | integer        | 否   | 展示排序，越小越靠前，默认 `0`                                       |
| `keywords`     | array[string]  | 否   | 关键词/别名列表，例如：`["星铁", "崩铁", "HSR"]`。每个关键词最大长度50字符，会自动去重和去空 |
| `cover_image`  | string         | 否   | 封面：传 http(s) 外链时后端会下载并转存到 `/media/ips/covers/`，也可直接传已有的 `/media/...` 路径；下载失败返回 `400`。响应里一律是绝对 URL |
| `is_personal` | boolean        | 否   | **仅管理员**在新建时生效：`true` = 创建归自己的**个人作品**，`false`/省略 = 官方全局作品。普通账号恒为个人作品（该字段被忽略）。`PERSONAL_IP_ENABLED=0` 时传 `true` 返回 `400` |
| `bgm_subject_id` | integer      | 否   | **仅管理员可写**；普通账号请走「八、BGM 导入接口」 |

##### 归属与同名规则

- 请求体**不接受** `user` 字段：归属由服务端决定——管理员默认写官方域，显式传 `is_personal=true` 时归自己；普通账号恒归自己。
- 归属**只在新建时生效**，更新接口会忽略 `is_personal`（作品不会在官方域 / 个人域之间跳转）。
- 名称唯一性按归属域判定：

| 操作者 | 情形 | 结果 |
| --- | --- | --- |
| 收藏者 | 已存在同名官方 IP | `400`「已存在同名官方 IP，请直接使用」 |
| 收藏者 | 自己已有同名个人 IP | `400`「你已创建过同名作品」 |
| 收藏者 | 其他用户有同名个人 IP | `201`（各自独立） |
| 管理员 | 已存在同名官方 IP（建官方） | `400`「该名称的官方作品已存在」 |
| 管理员 | 建个人作品，但已有同名官方 IP | `400`「该名称的官方作品已存在」 |
| 管理员 | 建个人作品，自己已有同名个人 IP | `400`「你已创建过同名作品」 |
| 管理员 | 建官方作品，其他用户有同名个人 IP | `201`（域独立，互不影响） |

##### 响应

返回创建后的IP作品详情（同 5.1.2），包含 `keywords` 字段显示已创建的关键词。

---

#### 5.1.4 更新IP作品

- **URL**：`PUT /api/ips/{id}/`（完整更新）
- **URL**：`PATCH /api/ips/{id}/`（部分更新）
- **说明**：更新IP作品信息。

##### 路径参数

| 参数名 | 类型 | 说明            |
| ------ | ---- | --------------- |
| `id`   | int  | IP作品主键 `id` |

##### 请求体（JSON）

**完整更新（PUT）**：

```json
{
  "name": "崩坏：星穹铁道（更新）",
  "subject_type": 4,
  "order": 10,
  "keywords": ["星铁", "崩铁", "HSR", "星穹铁道"]
}
```

**部分更新（PATCH）**：

```json
{
  "subject_type": 2,
  "order": 20,
  "keywords": ["星铁", "崩铁"]
}
```

##### 字段说明

| 字段名         | 类型           | 必填 | 说明                                                                 |
| -------------- | -------------- | ---- | -------------------------------------------------------------------- |
| `name`         | string         | 否   | 作品名，最大长度100字符（PUT 必填，PATCH 可选）                      |
| `subject_type` | integer        | 否   | 作品类型：`1`=书籍, `2`=动画, `3`=音乐, `4`=游戏, `6`=三次元/特摄。可为 `null`（PUT 可选，PATCH 可选） |
| `order`        | integer        | 否   | 展示排序，越小越靠前（PUT 可选，PATCH 可选）                         |
| `keywords`     | array[string]  | 否   | 关键词/别名列表，例如：`["星铁", "崩铁", "HSR"]`。每个关键词最大长度50字符。更新时会**完全替换**现有关键词列表（删除不在列表中的关键词，添加新关键词） |
| `cover_image`  | string         | 否   | 作品封面：外链会下载转存到 `/media/ips/covers/`，也可传已有 `/media/...` 路径，最大长度500字符；传 `null` 或空字符串表示清除（回落到首字占位，旧文件会被清理）；换图时响应返回新的绝对 URL |

##### 响应

返回更新后的IP作品详情（同 5.1.2），包含 `keywords` 字段显示更新后的关键词。

> **注意**：如果 `keywords` 字段在请求中未提供，则不会修改现有关键词。如果提供了 `keywords` 字段（即使是空数组 `[]`），则会按照提供的列表完全替换现有关键词。

---

#### 5.1.5 删除IP作品

- **URL**：`DELETE /api/ips/{id}/`
- **说明**：删除指定的IP作品。

##### 路径参数

| 参数名 | 类型 | 说明            |
| ------ | ---- | --------------- |
| `id`   | int  | IP作品主键 `id` |

##### 响应

- 成功：返回 `204 No Content`（作品下的角色与关键词随之级联删除）
- `409 Conflict`：该作品下仍有谷子（`Goods.ip` 是 PROTECT），返回
  `{"detail": "该作品下还有 N 件谷子，请先移走或删除这些谷子后再删除作品"}`
- `403`：非管理员试图删除官方 IP（官方 IP 只有管理员可写）
- `404`：访问他人的个人 IP（管理员同样 `404`）

---

#### 5.1.6 获取IP作品下的所有角色

- **URL**：`GET /api/ips/{id}/characters/`
- **说明**：获取指定IP作品下的所有角色列表。这是通过IP获取角色的专用接口，语义更清晰。

##### 路径参数

| 参数名 | 类型 | 说明            |
| ------ | ---- | --------------- |
| `id`   | int  | IP作品主键 `id` |

##### 响应示例

```json
[
  {
    "id": 5,
    "name": "流萤",
    "ip": {
      "id": 1,
      "name": "崩坏：星穹铁道",
      "subject_type": 4
    },
    "avatar": null,
    "gender": "female"
  },
  {
    "id": 6,
    "name": "花火",
    "ip": {
      "id": 1,
      "name": "崩坏：星穹铁道",
      "subject_type": 4
    },
    "avatar": "https://cdn.example.com/characters/huohuo.jpg",
    "gender": "female"
  }
]
```

**字段说明**：
- `id`：角色 ID，用于后续筛选参数。
- `name`：角色名。
- `ip`：所属IP作品信息（已展开，避免前端二次请求），包含 `subject_type` 字段。
- `avatar`：角色头像 URL（可选）。
- `gender`：角色性别：`male`(男) / `female`(女) / `other`(其他)。

> **注意**：此接口与 `GET /api/characters/?ip={id}` 功能相同，但提供更直观的 RESTful 语义。可以根据前端使用习惯选择使用哪个接口。

---

#### 5.1.7 批量更新IP作品排序

- **URL**：`POST /api/ips/batch-update-order/`
- **说明**：批量更新多个IP作品的排序值。用于前端通过拖拽等方式调整IP作品顺序后，批量更新排序值。支持同时更新多个IP作品的 `order` 字段。

##### 请求体（JSON）

```json
{
  "items": [
    {
      "id": 1,
      "order": 10
    },
    {
      "id": 2,
      "order": 20
    }
  ]
}
```

##### 字段说明

| 字段名 | 类型           | 必填 | 说明                                                                 |
| ------ | -------------- | ---- | -------------------------------------------------------------------- |
| `items`| array[object]  | 是   | IP作品排序项列表，每个项包含 `id` 和 `order` 字段                    |
| `id`   | integer        | 是   | IP作品ID                                                             |
| `order`| integer        | 是   | 排序值，值越小越靠前。用于控制IP作品的展示顺序                      |

##### 约束说明

- `items` 列表不能为空
- `items` 列表中不能有重复的IP作品ID
- 所有提供的IP作品ID必须存在，否则会返回错误

##### 响应示例

**成功响应**：

```json
{
  "detail": "成功更新 2 个IP作品的排序",
  "updated_count": 2,
  "ips": [
    {
      "id": 1,
      "name": "崩坏：星穹铁道",
      "subject_type": 4,
      "order": 10,
      "keywords": [
        {
          "id": 1,
          "value": "星铁"
        }
      ],
      "character_count": 5
    },
    {
      "id": 2,
      "name": "原神",
      "subject_type": null,
      "order": 20,
      "keywords": [],
      "character_count": 3
    }
  ]
}
```

##### 错误响应

**IP作品ID不存在**：

```json
{
  "detail": "以下IP作品ID不存在: [999]"
}
```

---

#### 5.1.8 预览 BGM 角色同步

- **URL**：`POST /api/ips/{id}/bgm-preview/`
- **说明**：从 Bangumi(BGM) API 拉取指定作品（subject）的最新角色列表，与本地数据库中该 IP 下的角色进行对比（diff），返回新增/缺失/匹配的角色列表。**不会写入数据库**，仅用于前端预览。
- **鉴权**：需要登录，仅 Admin 可写，User 可读。

##### 路径参数

| 参数名 | 类型 | 说明            |
| ------ | ---- | --------------- |
| `id`   | int  | IP作品主键 `id` |

##### 请求体（JSON）

```json
{
  "subject_id": 12345
}
```

| 字段名       | 类型    | 必填 | 说明                                                                 |
| ------------ | ------- | ---- | -------------------------------------------------------------------- |
| `subject_id` | integer | 否   | BGM 作品 ID。如果 IP 已绑定 `bgm_subject_id` 可不传；首次同步时需要传入 |

##### 响应示例

```json
{
  "ip_id": 1,
  "ip_name": "崩坏：星穹铁道",
  "bgm_subject_id": 12345,
  "bgm_subject_name": "崩坏：星穹铁道",
  "bgm_subject_type": 4,
  "subject_type_will_update": false,
  "will_link_subject": true,
  "items": [
    {
      "character_name": "流萤",
      "bgm_character_id": 123456,
      "action": "create",
      "reason": null
    },
    {
      "character_name": "花火",
      "bgm_character_id": 123457,
      "action": "create",
      "reason": null
    }
  ],
  "summary": {
    "create": 2,
    "match": 0,
    "resolve": 0
  }
}
```

##### 字段说明

| 字段名                    | 类型           | 说明                                               |
| ------------------------- | -------------- | -------------------------------------------------- |
| `ip_id`                   | int            | IP 作品 ID                                         |
| `bgm_subject_id`          | int            | BGM 作品 ID                                        |
| `bgm_subject_type`        | int            | BGM 作品类型                                       |
| `subject_type_will_update`| bool           | 是否将更新 IP 的 `subject_type`                    |
| `will_link_subject`       | bool           | 是否将绑定 BGM subject_id                          |
| `items`                   | array[object]  | diff 明细，每项包含角色名、BGM ID、操作类型        |
| `action`                  | string         | 操作类型：`create`（创建）、`match`（已有匹配）、`resolve`（冲突待解） |
| `summary`                 | object         | summary：各操作类型的总数                           |

---

#### 5.1.9 执行 BGM 角色同步

- **URL**：`POST /api/ips/{id}/bgm-sync/`
- **说明**：应用用户确认的 BGM diff，批量新增角色、回填 BGM 角色 ID，可选同步 `subject_type`。服务端会重新拉取 BGM subject 信息以确保最新。
- **鉴权**：需要登录，仅 Admin 可写，User 可读。

##### 路径参数

| 参数名 | 类型 | 说明            |
| ------ | ---- | --------------- |
| `id`   | int  | IP作品主键 `id` |

##### 请求体（JSON）

```json
{
  "subject_id": 12345,
  "items": [
    { "character_name": "流萤", "bgm_character_id": 123456, "action": "create" },
    { "character_name": "花火", "bgm_character_id": 123457, "action": "create" }
  ],
  "update_subject_type": true
}
```

| 字段名                | 类型           | 必填 | 说明                                               |
| --------------------- | -------------- | ---- | -------------------------------------------------- |
| `subject_id`          | integer        | 否   | BGM 作品 ID，同 bgm-preview                        |
| `items`               | array[object]  | 是   | 基于 bgm-preview 的结果，用户勾选后传回            |
| `update_subject_type` | boolean        | 否   | 是否同步更新 IP 的 `subject_type`，默认 `true`     |

##### 响应示例

```json
{
  "ip_id": 1,
  "ip_name": "崩坏：星穹铁道",
  "bgm_subject_id": 12345,
  "items": [
    {
      "character_name": "流萤",
      "bgm_character_id": 123456,
      "action": "create",
      "status": "created",
      "character_id": 5,
      "error": null
    }
  ],
  "summary": { "created": 2, "skipped": 0, "errors": 0 }
}
```

##### 使用流程

1. 调用 `bgm-preview` 获取 diff 预览（不写库）
2. 前端展示 diff 列表，用户勾选确认
3. 调用 `bgm-sync` 将用户选择的结果提交，后端执行新增/匹配

---

#### 5.1.10 批量补齐作品封面（Bangumi 条目图）

- **URL**：`POST /api/ips/fetch-covers/`
- **权限**：仅 `Admin`（普通用户 / 匿名返回 403）
- **说明**：为缺失封面的 IP 从 Bangumi 解析封面、**转存到本站媒体目录**后写库。
  - 解析到的外链会先下载到 `MEDIA_ROOT/ips/covers/`，库里只存 `/media/...` 路径；下载失败按 `error` 处理（不写 `cover_checked_at`，可立即重试）；
  - 已绑定 `bgm_subject_id` 的 IP 走 `GET /v0/subjects/{id}` 的 `images`；
  - 未绑定的 IP 走 `POST /v0/search/subjects` 按作品名搜索，**只接受名称精确匹配**的候选，且**不会回写** `bgm_subject_id`；
  - **只有得出结论的尝试才写 `cover_checked_at`**：命中（`updated`）或 BGM 确实没有同名条目（`no_match`）默认 7 天内不再重试（`force=true` 可绕过）；**网络失败（`error`）不写时间戳**，下次调用/手动重试仍会处理它（避免断网一轮把作品锁死 7 天）；
  - 相邻两次 BGM 请求间隔 0.25s，单次最多 50 条，避免长时间占用请求。

##### 请求体（JSON，全部可选）

| 参数名  | 类型           | 说明                                                        |
| ------- | -------------- | ----------------------------------------------------------- |
| `ids`   | array[int]     | 只处理这些 IP；不存在的 ID 计入 `skipped`                    |
| `force` | boolean        | `true` 时忽略封面与时间节流并覆盖已有封面，默认 `false`      |
| `limit` | int            | 本次最多处理条数，夹在 `1..50`，默认 `20`                    |

##### 响应示例

```json
{
  "updated": 1,
  "checked": 2,
  "skipped": 0,
  "items": [
    { "id": 1, "name": "崩坏：星穹铁道", "cover_image": "/media/ips/covers/9f1c2b7d4e5a6c8b.jpg", "status": "updated" },
    { "id": 2, "name": "黑执事", "cover_image": null, "status": "no_match" }
  ],
  "failed": [{ "id": 2, "name": "黑执事", "reason": "BGM 搜索未找到同名条目" }],
  "remaining": 12
}
```

**字段说明**：
- `updated`：本次成功写入封面的数量。
- `checked`：本次得出**结论**（写入节流时间戳）的 IP 数量，不含网络失败。
- `items`：本次处理过的 IP、最终封面值与单条 `status`（`updated` / `no_match` / `error`）；未取到封面时为 `null`。
- `failed`：未命中或请求失败的明细（`reason` 为原因）。
- `remaining`：候选队列中尚未处理的 IP 数量；前端据此续跑（`force=true` 时恒为 `0`）。网络失败的 IP 因为不写 `cover_checked_at`，会继续留在候选队列里。

---

#### 5.1.11 重新解析单个作品封面

- **URL**：`POST /api/ips/{id}/fetch-cover/`
- **权限**：仅 `Admin`
- **说明**：强制重算单个 IP 的封面并立即写库。不带请求体。
- **前端入口已撤下**（2026-11）：新增/编辑 IP 弹窗不再提供「从 Bangumi 取封面」按钮，接口保留给运维与脚本使用；取到的封面同样转存到本站媒体目录。

##### 响应示例

```json
{
  "id": 1,
  "name": "崩坏：星穹铁道",
  "cover_image": "http://192.168.3.150:8000/media/ips/covers/9f1c2b7d4e5a6c8b.jpg",
  "bgm_subject_id": 360097,
  "status": "updated",
  "detail": "",
  "resolved": true
}
```

**字段说明**：
- `status`：`updated`（取到封面）/ `no_match`（BGM 无同名条目或无图）/ `error`（BGM 请求失败）。
- `resolved`：本次是否解析到新封面。
- `status=error` 时不写 `cover_checked_at`，可以直接再点一次重试。
- `detail`：未解析到时的人类可读原因。
- `cover_image`：对外返回**绝对 URL**（库里存的是 `/media/ips/covers/...`）。

> **历史数据迁移**：`python manage.py cache_ip_covers`（干跑）/ `--apply`（真正下载并回写）会把库里残留的 BGM 外链封面逐个转存到本站；成功的不重复处理，失败的打印原因后可重跑。

---

### 5.2 角色 CRUD 接口

#### 5.2.1 获取角色列表

- **URL**：`GET /api/characters/`
- **说明**：获取所有角色列表，支持按IP过滤，用于筛选器下拉选项。

##### 查询参数（全部可选）

| 参数名      | 类型   | 说明                                    |
| ----------- | ------ | --------------------------------------- |
| `ip`        | int    | IP ID，精确过滤，例如 `/api/characters/?ip=1` |
| `name`      | string | 按角色名精确或模糊匹配（`exact` / `icontains`） |
| `search`    | string | 轻量搜索：在 `name`、`ip__name`、`ip__keywords__value` 上匹配 |

> 示例：获取"崩坏：星穹铁道"下的所有角色：
>
> `/api/characters/?ip=1`

##### 响应示例

```json
[
  {
    "id": 5,
    "name": "流萤",
    "ip": {
      "id": 1,
      "name": "崩坏：星穹铁道",
      "subject_type": 4
    },
    "avatar": null,
    "gender": "female"
  },
  {
    "id": 6,
    "name": "花火",
    "ip": {
      "id": 1,
      "name": "崩坏：星穹铁道",
      "subject_type": 4
    },
    "avatar": "https://cdn.example.com/characters/huohuo.jpg",
    "gender": "female"
  }
]
```

**字段说明**：
- `id`：角色 ID，用于后续筛选参数。
- `name`：角色名。
- `ip`：所属IP作品信息（已展开，避免前端二次请求），包含 `subject_type` 字段。
- `avatar`：角色头像URL或路径。可以是：
  - 服务器内路径：返回完整URL（如 `http://your-domain.com/media/characters/xxx.jpg`）
  - 外部URL：直接返回（如 `https://example.com/avatar.jpg`）
  - `null`：未设置头像
- `gender`：角色性别：`male`(男) / `female`(女) / `other`(其他)，若不传则默认 `female`。

---

#### 5.2.2 获取角色详情

- **URL**：`GET /api/characters/{id}/`
- **说明**：获取单个角色的详细信息。

##### 路径参数

| 参数名 | 类型 | 说明            |
| ------ | ---- | --------------- |
| `id`   | int  | 角色主键 `id`   |

##### 响应示例

```json
{
  "id": 5,
  "name": "流萤",
  "ip": {
    "id": 1,
    "name": "崩坏：星穹铁道",
    "subject_type": 4
  },
  "avatar": null,
  "gender": "female"
}
```

---

#### 5.2.3 创建角色

- **URL**：`POST /api/characters/`
- **说明**：
  - 创建新角色，`ip_id` 必须落在自己有权维护的 IP 上。
  - **管理员**：官方 IP + 自己名下的个人 IP；**收藏者**：只能挂到自己的个人 IP（官方 IP / 他人个人 IP → `400`，错误形如 `{"ip_id": ["Invalid pk ..."]}`）。
  - 角色列表 / 详情同样按 IP 归属收敛：他人个人 IP 下的角色对任何人（含管理员）都是 `404`。

##### 请求体（JSON）

**方式一：使用URL字符串（JSON格式）**

```json
{
  "name": "流萤",
  "ip_id": 1,
  "avatar": "https://example.com/avatar.jpg",
  "gender": "female"
}
```

**方式二：文件上传（multipart/form-data格式）**

```
name: 流萤
ip_id: 1
avatar: <file>
gender: female
```

##### 字段说明

| 字段名   | 类型   | 必填 | 说明                                                         |
| -------- | ------ | ---- | ------------------------------------------------------------ |
| `name`   | string | 是   | 角色名，最大长度100字符，同一IP下必须唯一                    |
| `ip_id`  | int    | 是   | 所属IP作品ID（使用 `ip_id` 而非 `ip`）                       |
| `avatar` | string/file | 否   | 角色头像。支持两种方式：<br>1. **URL字符串**：直接传入外部URL（如 `https://example.com/avatar.jpg`）<br>2. **文件上传**：使用 `multipart/form-data` 上传图片文件，后端会自动压缩到约300KB以下并保存到服务器，返回服务器路径的完整URL |
| `gender` | string | 否   | 角色性别：`male`(男) / `female`(女) / `other`(其他)，不传时后端默认保存为 `female` |

> **头像字段说明**：
> - 如果上传的是文件：文件会被自动压缩（最大300KB），保存到服务器的 `media/characters/` 目录，接口返回完整URL（如 `http://your-domain.com/media/characters/xxx.jpg`）
> - 如果传入的是URL字符串：URL会被直接存储，接口直接返回该URL（如 `https://example.com/avatar.jpg`）
> - 如果传入空字符串或 `null`：不设置头像

##### 响应

返回创建后的角色详情（同 5.2.2）。

---

#### 5.2.4 更新角色

- **URL**：`PUT /api/characters/{id}/`（完整更新）
- **URL**：`PATCH /api/characters/{id}/`（部分更新）
- **说明**：更新角色信息。

##### 路径参数

| 参数名 | 类型 | 说明            |
| ------ | ---- | --------------- |
| `id`   | int  | 角色主键 `id`   |

##### 请求体（JSON）

**方式一：使用URL字符串（JSON格式）**

```json
{
  "name": "流萤（更新）",
  "ip_id": 1,
  "avatar": "https://cdn.example.com/characters/liuying.jpg",
  "gender": "female"
}
```

**方式二：文件上传（multipart/form-data格式）**

```
name: 流萤（更新）
ip_id: 1
avatar: <file>
gender: female
```

> **更新说明**：更新时支持与创建时相同的两种头像方式（URL字符串或文件上传）。如果上传新文件，旧的头像文件（仅限本地文件）会被自动删除。

##### 响应

返回更新后的角色详情（同 5.2.2）。

---

#### 5.2.5 删除角色

- **URL**：`DELETE /api/characters/{id}/`
- **说明**：删除指定的角色。

##### 路径参数

| 参数名 | 类型 | 说明            |
| ------ | ---- | --------------- |
| `id`   | int  | 角色主键 `id`   |

##### 响应

- 成功：返回 `204 No Content`
- 失败：如果该角色下有关联的谷子，将返回错误（受外键保护）

---

#### 5.2.6 角色统计（推し力 / 热度 / 排行）

- **URL**：`GET /api/characters/{id}/stats/`
- **说明**：获取指定角色的综合统计数据，包含推し力评分、作品热度、各类分布和排行。适合用于角色详情页的统计面板展示。
- **鉴权**：需要登录，管理员可查看全站数据，普通用户只看自己的数据。

##### 路径参数

| 参数名 | 类型 | 说明            |
| ------ | ---- | --------------- |
| `id`   | int  | 角色主键 `id`   |

##### 响应结构总览

```json
{
  "character": { "id": 5, "name": "流萤", "ip": {...}, "avatar": null, "gender": "female" },
  "overview": { "goods_count": 25, "quantity_sum": 35, "value_sum": "1800.00", "category_count": 5 },
  "oshi_power": { "score": 85, "level": "本命", "rank": 3, "total_characters": 50, "components": {...}, "raw_metrics": {...} },
  "ip_heat": {
    "ip": { "id": 1, "name": "崩坏：星穹铁道", "subject_type": 4 },
    "platform_heat": { "score": 78, "level": "热门", "rank": 2, "total_ips": 10, "components": {...}, "raw_metrics": {...} },
    "my_heat": { "score": 65, "level": "升温", "rank": 1, "total_ips": 5, "components": {...}, "raw_metrics": {...} }
  },
  "distributions": {
    "status": [{ "status": "in_cabinet", "label": "在馆", "goods_count": 20, "quantity_sum": 28 }],
    "is_official": [{ "is_official": true, "label": "官谷", "goods_count": 22, "quantity_sum": 30 }],
    "category_top": [{ "category_id": 2, "category__name": "立牌", "goods_count": 10, "quantity_sum": 12, "value_sum": "800.00" }]
  },
  "trends": {
    "purchase_date": [{ "bucket": "2024-01-01", "goods_count": 2, "quantity_sum": 3, "value_sum": "200.00" }],
    "created_at": [{ "bucket": "2024-01-01", "goods_count": 5, "quantity_sum": 6 }]
  },
  "rankings": {
    "global_top": [{ "id": 5, "name": "流萤", "ip_name": "崩坏：星穹铁道", "score": 85, "goods_count": 25 }],
    "current": { "id": 5, "name": "流萤", "ip_name": "崩坏：星穹铁道", "score": 85, "goods_count": 25 }
  }
}
```

##### 字段说明

| 字段名          | 类型   | 说明                                                                 |
| --------------- | ------ | -------------------------------------------------------------------- |
| `character`     | object | 角色基本信息（同 5.2.2 响应格式）                                    |
| `overview`      | object | 概览卡片：`goods_count`（谷子种数）、`quantity_sum`（总数量）、`value_sum`（总金额）、`category_count`（覆盖品类数） |
| `oshi_power`    | object | **推し力评分**：基于数量、金额、品类覆盖度等计算的用户个人评分       |
| `score`         | int    | 推し力综合评分（0~100）                                              |
| `level`         | string | 推し力等级：未开厨 / 初识 / 心动 / 上头 / 本命 / 神推                |
| `rank`          | int    | 在所有角色中的排名                                                   |
| `total_characters` | int | 参与排行的角色总数                                                |
| `components`    | object | 各维度百分位贡献明细（`{value, quantity, goods_count, category_breadth}`） |
| `ip_heat`       | object | **作品热度**：分全站热度（`platform_heat`）和个人热度（`my_heat`）   |
| `platform_heat` | object | 全站热度：基于收藏人数、总数量等计算的 IP 热度                       |
| `my_heat`       | object | 个人热度：基于个人收藏、品类覆盖等计算的 IP 热度                     |
| `level`         | string | 热度等级：无热度 / 小众 / 升温 / 热门 / 爆热                         |
| `distributions` | object | 各类分布（状态、官非、品类 Top10）                                   |
| `trends`        | object | 时间趋势（入手日期、创建日期）                                       |
| `rankings`      | object | 角色排行（全站 Top10 + 当前角色排名）                                |

> **推し力说明**：推し力评分基于用户个人的角色收藏数据，包括金额（45%权重）、总数量（25%）、谷子种数（20%）、品类覆盖（10%）四个维度，综合百分位算法计算。0 分表示无收藏，100 分为满分。
>
> **热度说明**：全站热度基于所有用户的收藏数据计算，包括收藏人数（45%）、总数量（20%）、谷子种数（15%）、金额（10%）、近期活跃度（10%）。

---

### 5.3 品类 CRUD 接口

品类支持树形结构，类似位置（StorageNode）的设计，支持无限级层级。

#### 5.3.1 获取品类列表

- **URL**：`GET /api/categories/`
- **说明**：获取所有品类列表，支持按父节点过滤，用于筛选器下拉选项。

##### 查询参数（全部可选）

| 参数名        | 类型   | 说明                                                                 |
| ------------ | ------ | -------------------------------------------------------------------- |
| `name`       | string | 按品类名精确或模糊匹配（`exact` / `icontains`）                      |
| `parent`     | int    | 父级品类 ID，精确过滤，例如 `/api/categories/?parent=1`              |
| `parent__isnull` | boolean | 是否根节点，`true` 表示只获取顶层品类（没有父节点的品类）        |
| `search`     | string | 轻量搜索：在 `name`、`path_name` 上匹配                             |
| `goods_count_scope` | string | 管理员专用，设为 `all` 时统计全站谷子数量（默认按当前用户统计） |

> 示例：
> - 获取所有顶层品类：`GET /api/categories/?parent__isnull=true`
> - 获取某个品类下的所有子品类：`GET /api/categories/?parent=1`
> - 管理员查看全站品类谷子统计：`GET /api/categories/?goods_count_scope=all`

##### 响应示例

```json
[
  {
    "id": 1,
    "name": "周边",
    "parent": null,
    "path_name": "周边",
    "color_tag": "#FF5733",
    "order": 0,
    "goods_count": 42
  },
  {
    "id": 2,
    "name": "吧唧",
    "parent": 1,
    "path_name": "周边/吧唧",
    "color_tag": "#33C3F0",
    "order": 0,
    "goods_count": 20
  },
  {
    "id": 3,
    "name": "圆形吧唧",
    "parent": 2,
    "path_name": "周边/吧唧/圆形吧唧",
    "color_tag": null,
    "order": 0,
    "goods_count": 12
  },
  {
    "id": 4,
    "name": "立牌",
    "parent": 1,
    "path_name": "周边/立牌",
    "color_tag": "#FFC300",
    "order": 10,
    "goods_count": 8
  }
]
```

**字段说明**：
- `id`：品类 ID，用于后续筛选参数。
- `name`：品类名称。
- `parent`：父级品类 ID，顶层品类为 `null`。
- `path_name`：完整路径，如：`周边/吧唧/圆形吧唧`。
- `color_tag`：颜色标签，用于UI展示，例如：`#FF5733`。可为 `null`。
- `order`：排序值，控制同级节点的展示顺序，值越小越靠前。
- `goods_count`：当前品类下（含所有子品类）的谷子总数量（`quantity` 汇总），默认按当前用户统计；草稿状态不统计。管理员可传 `?goods_count_scope=all` 查看全站。**该字段仅在列表和树接口返回，详情接口不返回**。

---

#### 5.3.2 获取品类详情

- **URL**：`GET /api/categories/{id}/`
- **说明**：获取单个品类的详细信息。

##### 路径参数

| 参数名 | 类型 | 说明            |
| ------ | ---- | --------------- |
| `id`   | int  | 品类主键 `id`   |

##### 响应示例

```json
{
  "id": 2,
  "name": "吧唧",
  "parent": 1,
  "path_name": "周边/吧唧",
  "color_tag": "#33C3F0",
  "order": 0
}
```

**字段说明**：同 5.3.1 响应示例。

---

#### 5.3.3 创建品类

- **URL**：`POST /api/categories/`
- **说明**：创建新品类，支持树形结构。如果不提供 `path_name`，系统会根据父节点自动生成。

##### 请求体（JSON）

**创建根节点品类**：

```json
{
  "name": "周边",
  "color_tag": "#FF5733",
  "order": 0
}
```

**创建子品类**：

```json
{
  "name": "吧唧",
  "parent": 1,
  "color_tag": "#33C3F0",
  "order": 0
}
```

**指定完整路径**：

```json
{
  "name": "圆形吧唧",
  "parent": 2,
  "path_name": "周边/吧唧/圆形吧唧",
  "order": 0
}
```

##### 字段说明

| 字段名     | 类型   | 必填 | 说明                                                                 |
| ---------- | ------ | ---- | -------------------------------------------------------------------- |
| `name`     | string | 是   | 品类名，最大长度50字符                                                |
| `parent`   | int    | 否   | 父级品类 ID，顶层品类可为 `null`                                     |
| `path_name`| string | 否   | 完整路径，**可选字段**。如果不提供，系统会根据父节点自动生成：<br>- 有父节点：`父节点路径 + "/" + 当前节点名称`<br>- 无父节点（根节点）：直接使用节点名称 |
| `color_tag`| string | 否   | 颜色标签，用于UI展示，例如：`#FF5733`。最大长度20字符                |
| `order`    | int    | 否   | 排序值，默认 0，控制同级节点的展示顺序                                |

##### 响应

返回创建后的品类详情（同 5.3.2）。

---

#### 5.3.4 更新品类

- **URL**：`PUT /api/categories/{id}/`（完整更新）
- **URL**：`PATCH /api/categories/{id}/`（部分更新）
- **说明**：更新品类信息。当父节点或名称改变时，系统会自动更新 `path_name`。

##### 路径参数

| 参数名 | 类型 | 说明            |
| ------ | ---- | --------------- |
| `id`   | int  | 品类主键 `id`   |

##### 请求体（JSON）

**完整更新（PUT）**：

```json
{
  "name": "吧唧（更新）",
  "parent": 1,
  "path_name": "周边/吧唧（更新）",
  "color_tag": "#33C3F0",
  "order": 10
}
```

**部分更新（PATCH）**：

```json
{
  "name": "吧唧（更新）",
  "order": 10
}
```

##### 字段说明

| 字段名     | 类型   | 必填 | 说明                                                                 |
| ---------- | ------ | ---- | -------------------------------------------------------------------- |
| `name`     | string | 否   | 品类名，最大长度50字符（PUT 必填，PATCH 可选）                        |
| `parent`   | int    | 否   | 父级品类 ID，顶层品类可为 `null`（PUT 可选，PATCH 可选）             |
| `path_name`| string | 否   | 完整路径，**可选字段**。如果不提供且父节点或名称改变，系统会自动重新生成 |
| `color_tag`| string | 否   | 颜色标签，用于UI展示，例如：`#FF5733`。最大长度20字符                |
| `order`    | int    | 否   | 排序值，默认 0，控制同级节点的展示顺序                                |

##### 响应

返回更新后的品类详情（同 5.3.2）。

> **注意**：
> - 如果更新了 `parent` 或 `name`，且未提供 `path_name`，系统会自动根据新的父节点和名称重新生成 `path_name`。
> - 如果明确提供了 `path_name`，则使用提供的值。

---

#### 5.3.5 删除品类

- **URL**：`DELETE /api/categories/{id}/`
- **说明**：删除指定的品类。删除父节点时，会**级联删除所有子节点**。删除前会检查是否有商品关联到此品类或其子品类。

##### 路径参数

| 参数名 | 类型 | 说明            |
| ------ | ---- | --------------- |
| `id`   | int  | 品类主键 `id`   |

##### 删除行为说明

1. **级联删除**：删除父节点时，会递归删除所有子节点（包括子节点的子节点等）。
2. **商品关联检查**：删除节点前，系统会检查是否有商品关联到该节点及其所有子节点。如果有商品关联，将返回错误，不会执行删除操作。
3. **事务保护**：删除操作在数据库事务中执行，确保原子性。

##### 响应

- **成功**：返回 `204 No Content`
- **失败**：
  - `400 Bad Request`：如果有商品关联到此品类或其子品类，返回错误信息，例如：
    ```json
    {
      "detail": "无法删除：有 5 个商品关联到此品类或其子品类，请先解除关联"
    }
    ```
  - `404 Not Found`：如果品类不存在

##### 示例

假设有以下品类结构：
```
周边 (id: 1)
  └── 吧唧 (id: 2)
      └── 圆形吧唧 (id: 3)
```

删除 `吧唧`（id: 2）时：
- 会同时删除 `圆形吧唧`（id: 3）
- 如果有商品关联到品类 2 或品类 3，删除操作会失败并返回错误

---

#### 5.3.6 获取品类树（一次性下发）

- **URL**：`GET /api/categories/tree/`
- **说明**：
  - 返回所有 `Category` 的扁平列表（含父子关系）。
  - 前端在内存中使用 `id`/`parent` 组装树结构（建议存入 Pinia/Vuex）。
  - 更新频率极低，后续可在此视图外层加缓存（例如 Redis）。

##### 请求参数（全部可选，同 5.3.1）

| 参数名        | 类型   | 说明                                                                 |
| ------------ | ------ | -------------------------------------------------------------------- |
| `name`       | string | 按品类名精确或模糊匹配                                                |
| `parent`     | int    | 父级品类 ID，精确过滤                                                 |
| `parent__isnull` | boolean | 是否根节点                                                        |
| `search`     | string | 轻量搜索                                                             |
| `goods_count_scope` | string | 管理员专用，设为 `all` 时统计全站谷子数量                  |

##### 响应示例

```json
[
  {
    "id": 1,
    "name": "周边",
    "parent": null,
    "path_name": "周边",
    "color_tag": "#FF5733",
    "order": 0,
    "goods_count": 42
  },
  {
    "id": 2,
    "name": "吧唧",
    "parent": 1,
    "path_name": "周边/吧唧",
    "color_tag": "#33C3F0",
    "order": 0,
    "goods_count": 20
  },
  {
    "id": 3,
    "name": "圆形吧唧",
    "parent": 2,
    "path_name": "周边/吧唧/圆形吧唧",
    "color_tag": null,
    "order": 0,
    "goods_count": 12
  },
  {
    "id": 4,
    "name": "立牌",
    "parent": 1,
    "path_name": "周边/立牌",
    "color_tag": "#FFC300",
    "order": 10,
    "goods_count": 8
  }
]
```

**字段说明**：同 5.3.1 响应示例。

---

#### 5.3.7 批量更新品类排序

- **URL**：`POST /api/categories/batch-update-order/`
- **说明**：批量更新多个品类的排序值。用于前端通过拖拽等方式调整品类顺序后，批量更新排序值。支持同时更新多个品类的 `order` 字段。

##### 请求体（JSON）

```json
{
  "items": [
    {
      "id": 1,
      "order": 10
    },
    {
      "id": 2,
      "order": 20
    },
    {
      "id": 4,
      "order": 30
    }
  ]
}
```

##### 字段说明

| 字段名 | 类型           | 必填 | 说明                                                                 |
| ------ | -------------- | ---- | -------------------------------------------------------------------- |
| `items`| array[object]  | 是   | 品类排序项列表，每个项包含 `id` 和 `order` 字段                      |
| `id`   | integer        | 是   | 品类ID                                                               |
| `order`| integer        | 是   | 排序值，值越小越靠前。用于控制同级节点的展示顺序                    |

##### 约束说明

- `items` 列表不能为空
- `items` 列表中不能有重复的品类ID
- 所有提供的品类ID必须存在，否则会返回错误

##### 响应示例

**成功响应**：

```json
{
  "detail": "成功更新 3 个品类的排序",
  "updated_count": 3,
  "categories": [
    {
      "id": 1,
      "name": "周边",
      "parent": null,
      "path_name": "周边",
      "color_tag": "#FF5733",
      "order": 10
    },
    {
      "id": 2,
      "name": "吧唧",
      "parent": 1,
      "path_name": "周边/吧唧",
      "color_tag": "#33C3F0",
      "order": 20
    },
    {
      "id": 4,
      "name": "立牌",
      "parent": 1,
      "path_name": "周边/立牌",
      "color_tag": "#FFC300",
      "order": 30
    }
  ]
}
```

**字段说明**：
- `detail`：操作结果描述
- `updated_count`：成功更新的品类数量
- `categories`：更新后的品类列表（按新的 `order` 值排序）

##### 错误响应

**品类ID不存在**：

```json
{
  "detail": "以下品类ID不存在: [5, 6]"
}
```

状态码：`400 Bad Request`

**请求体验证失败**：

```json
{
  "items": [
    {
      "id": ["This field is required."]
    }
  ]
}
```

状态码：`400 Bad Request`

**items列表为空**：

```json
{
  "items": ["items列表不能为空"]
}
```

状态码：`400 Bad Request`

**有重复的品类ID**：

```json
{
  "items": ["items列表中不能有重复的品类ID"]
}
```

状态码：`400 Bad Request`

##### 使用场景

- **拖拽排序**：前端实现拖拽排序功能后，将新的顺序通过此接口批量更新
- **手动调整顺序**：管理员手动调整品类顺序后，批量提交更新
- **批量初始化排序**：批量设置多个品类的初始排序值

##### 注意事项

1. **事务保护**：更新操作在数据库事务中执行，确保原子性。如果任何一个品类更新失败，整个操作会回滚。
2. **排序范围**：排序值 `order` 只在**同级节点**之间有效。不同父节点下的子节点可以拥有相同的 `order` 值。
3. **性能考虑**：建议前端在用户完成拖拽操作后再调用此接口，避免频繁请求。可以使用防抖（debounce）或节流（throttle）来优化。

##### 示例

假设有以下品类结构：
```
周边 (id: 1, order: 0)
  ├── 吧唧 (id: 2, order: 0)
  └── 立牌 (id: 4, order: 10)
```

用户通过拖拽将顺序调整为：立牌 -> 吧唧，则请求：

```json
{
  "items": [
    {
      "id": 4,
      "order": 0
    },
    {
      "id": 2,
      "order": 10
    }
  ]
}
```

更新后，同级节点（都是"周边"的子节点）的排序变为：
```
周边 (id: 1, order: 0)
  ├── 立牌 (id: 4, order: 0)  ← 现在排在前面
  └── 吧唧 (id: 2, order: 10) ← 现在排在后面
```

---

### 5.4 主题 CRUD 接口

主题用于对谷子进行分类标记，例如：夏日主题、节日主题、限定主题等。

#### 5.4.1 获取主题列表

- **URL**：`GET /api/themes/`
- **说明**：获取所有主题列表，用于筛选器下拉选项。

##### 查询参数（全部可选）

| 参数名      | 类型   | 说明                                    |
| ----------- | ------ | --------------------------------------- |
| `name`      | string | 按主题名精确或模糊匹配（`exact` / `icontains`） |
| `search`    | string | 轻量搜索：在 `name`、`description` 上匹配 |

##### 响应示例

```json
[
  {
    "id": 1,
    "name": "夏日主题",
    "description": "2024年夏季限定主题",
    "created_at": "2024-06-01T00:00:00Z"
  },
  {
    "id": 2,
    "name": "节日主题",
    "description": "节日限定主题",
    "created_at": "2024-09-01T00:00:00Z"
  }
]
```

**字段说明**：
- `id`：主题 ID，用于后续筛选参数。
- `name`：主题名称。
- `description`：主题描述（可选）。
- `created_at`：创建时间。

**使用示例**：
- 搜索主题：`GET /api/themes/?search=夏日`
- 精确匹配：`GET /api/themes/?name=夏日主题`

---

#### 5.4.2 获取主题详情

- **URL**：`GET /api/themes/{id}/`
- **说明**：获取单个主题的详细信息。

##### 路径参数

| 参数名 | 类型 | 说明            |
| ------ | ---- | --------------- |
| `id`   | int  | 主题主键 `id`   |

##### 响应示例

```json
{
  "id": 1,
  "name": "夏日主题",
  "description": "2024年夏季限定主题",
  "created_at": "2024-06-01T00:00:00Z",
  "images": [
    {
      "id": 1,
      "image": "http://example.com/media/themes/extra/xxx.jpg",
      "label": "海报"
    },
    {
      "id": 2,
      "image": "http://example.com/media/themes/extra/yyy.jpg",
      "label": "物料细节"
    }
  ]
}
```

**字段说明**：
- `id`：主题 ID，用于后续筛选参数。
- `name`：主题名称。
- `description`：主题描述（可选）。
- `created_at`：创建时间。
- `images`：主题附加图片列表（只读），来源于主题附加图片表；每项包含 `id`、`image`（图片 URL）、`label`（可选标签，如：海报、物料细节）。主题多图的上传与删除请使用下文 5.4.6 的接口。

---

#### 5.4.3 创建主题

- **URL**：`POST /api/themes/`
- **说明**：创建新主题。

##### 请求体（JSON）

```json
{
  "name": "夏日主题",
  "description": "2024年夏季限定主题"
}
```

##### 字段说明

| 字段名       | 类型   | 必填 | 说明                                      |
| ------------ | ------ | ---- | ----------------------------------------- |
| `name`       | string | 是   | 主题名称，必须唯一，最大长度100字符       |
| `description`| string | 否   | 主题描述，最大长度不限                    |

##### 响应

返回创建后的主题详情（同 5.4.2）。

---

#### 5.4.4 更新主题

- **URL**：`PUT /api/themes/{id}/`（完整更新）
- **URL**：`PATCH /api/themes/{id}/`（部分更新）
- **说明**：更新主题信息。

##### 路径参数

| 参数名 | 类型 | 说明            |
| ------ | ---- | --------------- |
| `id`   | int  | 主题主键 `id`   |

##### 请求体（JSON）

**完整更新（PUT）**：

```json
{
  "name": "夏日主题（更新）",
  "description": "2024年夏季限定主题（已更新）"
}
```

**部分更新（PATCH）**：

```json
{
  "description": "2024年夏季限定主题（已更新）"
}
```

##### 字段说明

| 字段名       | 类型   | 必填 | 说明                                      |
| ------------ | ------ | ---- | ----------------------------------------- |
| `name`       | string | 否   | 主题名称，最大长度100字符（PUT 必填，PATCH 可选） |
| `description`| string | 否   | 主题描述（PUT 可选，PATCH 可选）          |

##### 响应

返回更新后的主题详情（同 5.4.2）。

---

#### 5.4.5 删除主题

- **URL**：`DELETE /api/themes/{id}/`
- **说明**：删除指定的主题。删除主题时，关联到该主题的谷子的 `theme` 字段会被设置为 `null`（因为使用了 `SET_NULL` 策略）。

##### 路径参数

| 参数名 | 类型 | 说明            |
| ------ | ---- | --------------- |
| `id`   | int  | 主题主键 `id`   |

##### 删除行为说明

1. **关联处理**：删除主题时，所有关联到该主题的谷子的 `theme` 字段会被自动设置为 `null`，不会删除谷子记录。
2. **事务保护**：删除操作在数据库事务中执行，确保原子性。

##### 响应

- **成功**：返回 `204 No Content`
- **失败**：`404 Not Found`（主题不存在）

##### 示例

假设有以下数据：
- 主题：`夏日主题`（id: 1）
- 谷子 A（id: abc123）关联到主题 1

删除 `夏日主题`（id: 1）时：
- 主题记录被删除
- 谷子 A 的 `theme` 字段会被设置为 `null`

---

#### 5.4.6 主题附加图片上传与管理

主题支持附加多张图片（如海报、物料细节等）。图片压缩策略与谷子补充图片相同（约 300KB 上限、自动压缩与尺寸缩放）。推荐前端使用本小节接口维护主题素材图。

##### 5.4.6.1 上传/更新主题附加图片

- **URL**：`POST /api/themes/{id}/upload-images/`
- **说明**：为主题批量上传新图片，或更新已有图片内容/标签。使用 `multipart/form-data`。

##### 路径参数

| 参数名 | 类型 | 说明            |
| ------ | ---- | --------------- |
| `id`   | int  | 主题主键 `id`   |

##### 请求体（multipart/form-data）

| 字段名              | 类型     | 必填 | 说明                                                                 |
| ------------------- | -------- | ---- | -------------------------------------------------------------------- |
| `additional_photos` | file[]   | 否*  | 图片文件数组，可一次上传多张。*与 `photo_ids` 至少提供其一           |
| `photo_ids`         | int[]    | 否*  | 图片 ID 数组。与 `additional_photos` 一一对应时表示更新已有图片；仅与 `label` 一起传时表示只更新这些图片的标签。*与 `additional_photos` 至少提供其一 |
| `label`             | string   | 否   | 统一标签，如：`海报`、`物料细节`。可为空。                            |

**使用场景**：
1. **仅新增图片**：只传 `additional_photos`（及可选 `label`）。
2. **更新图片内容与标签**：同时传 `additional_photos` 与 `photo_ids`，数量必须一致，可选 `label`。
3. **仅更新标签**：只传 `photo_ids` 与 `label`，不传 `additional_photos`。

##### 响应

成功时返回更新后的主题详情（同 5.4.2），其中 `images` 为当前全部主题附加图片列表。

##### 错误响应

- 未提供 `additional_photos` 且未提供 `photo_ids`：`400 Bad Request`，`{"detail": "请提供 additional_photos 文件或 photo_ids 参数"}`。
- `photo_ids` 与 `additional_photos` 数量不一致：`400 Bad Request`，`{"detail": "photo_ids 数量必须与 additional_photos 数量一致"}`。
- 某 `photo_id` 不存在或不属于该主题：`400 Bad Request`，`{"detail": "图片 ID xxx 不存在或不属于该主题"}`。

---

##### 5.4.6.2 删除单张主题附加图片

- **URL**：`DELETE /api/themes/{id}/images/{photo_id}/`
- **说明**：删除指定的一张主题附加图片。

##### 路径参数

| 参数名     | 类型 | 说明                  |
| ---------- | ---- | --------------------- |
| `id`       | int  | 主题主键 `id`         |
| `photo_id` | int  | 主题附加图片主键 `id` |

##### 响应

- **成功**：返回更新后的主题详情（同 5.4.2）。
- **失败**：`404 Not Found`，附加图片不存在或不属于该主题时返回 `{"detail": "附加图片不存在或不属于该主题"}`。

---

##### 5.4.6.3 批量删除主题附加图片

- **URL**：`DELETE /api/themes/{id}/images/?photo_ids=1,2,3`
- **说明**：按图片 ID 批量删除主题附加图片。

##### 路径参数与查询参数

| 参数名     | 类型   | 说明                              |
| ---------- | ------ | --------------------------------- |
| `id`       | int    | 主题主键（路径）                  |
| `photo_ids`| string | 查询参数，多个 ID 用逗号分隔，必填 |

##### 响应

- **成功**：返回更新后的主题详情（同 5.4.2）。
- **失败**：
  - 未提供 `photo_ids`：`400 Bad Request`，`{"detail": "请提供 photo_ids 查询参数，多个ID用逗号分隔，例如：?photo_ids=1,2,3"}`。
  - 部分 ID 不存在或不属于该主题：`400 Bad Request`，`{"detail": "以下图片ID不存在或不属于该主题: [xxx]"}`。

---

#### 5.4.7 主题模板默认值

- **URL**：`GET /api/themes/{id}/template/`（读取）
- **URL**：`POST /api/themes/{id}/template/`（创建/更新）
- **说明**：
  - 为主题配置新建谷子时的默认值模板（IP、是否官谷、备注）。模板不再保存谷子名称、角色和入手日期。
  - 该模板与主题为一对一关系，用于批量录入同一主题的谷子时自动填充常用字段。
  - `GET` 返回当前模板数据（如未设置则 `template` 字段为 `null`）及该主题的所有图片。
  - `POST` 创建或更新模板（upsert 语义）。

##### 路径参数

| 参数名 | 类型 | 说明 |
| ------ | ---- | ---- |
| `id`   | int  | 主题主键 `id` |

##### GET 响应示例

```json
{
  "template": {
    "id": 1,
    "theme": 1,
    "ip": { "id": 1, "name": "原神", "subject_type": 4 },
    "ip_id": 1,
    "is_official": true,
    "notes": null,
    "created_at": "2025-06-01T00:00:00Z",
    "updated_at": "2025-06-01T00:00:00Z"
  },
  "images": [
    { "id": 5, "image": "http://example.com/media/themes/extra/abc.jpg", "label": "主图" }
  ]
}
```

`template` 为 `null` 时表示尚未设置模板。

##### POST 请求体（JSON）

```json
{
  "ip_id": 1,
  "is_official": true,
  "notes": null
}
```

| 字段名 | 类型 | 必填 | 说明 |
| ------ | ---- | ---- | ---- |
| `ip_id` | integer | 是 | 默认 IP 作品 ID |
| `is_official` | boolean | 否 | 是否官谷 |
| `notes` | string | 否 | 默认备注 |

##### POST 响应

返回更新后的模板数据（同 GET 响应中的 `template` 对象）。

> 注意：模板只保存 IP、是否官谷和备注；历史客户端如果仍传入 `name`、`character_ids`、`purchase_date`，后端会忽略这些字段。

---

#### 5.4.8 从谷子复制图片到主题

- **URL**：`POST /api/themes/{id}/copy-images-from-goods/`
- **说明**：将指定谷子的主图和附加图片复制到主题的图片池中，方便将某个谷子的素材图复用到主题展示。

##### 路径参数

| 参数名 | 类型 | 说明 |
| ------ | ---- | ---- |
| `id`   | int  | 主题主键 `id` |

##### 请求体（JSON）

```json
{
  "goods_id": "e4c1cb33-5cd3-4f94-bfc7-9de0b99f5a10"
}
```

| 字段名 | 类型 | 必填 | 说明 |
| ------ | ---- | ---- | ---- |
| `goods_id` | UUID(string) | 是 | 要复制图片的谷子 ID |

##### 响应示例

```json
{
  "copied_count": 3,
  "id": 1,
  "name": "夏日主题",
  "description": "2024年夏季限定主题",
  "created_at": "2024-06-01T00:00:00Z",
  "images": [
    { "id": 1, "image": "http://example.com/media/themes/extra/xxx.jpg", "label": "主图" },
    { "id": 2, "image": "http://example.com/media/themes/extra/yyy.jpg", "label": "附件图片" }
  ],
  "template": null
}
```

**字段说明**：
- `copied_count`：成功复制的图片数量
- 其余字段为更新后的主题详情

##### 约束说明
- 谷子必须属于该主题（`goods.theme_id == theme.id`），否则返回 400
- 谷子不存在或不属于主题用户时返回 404
- 主图标签固定为 `"主图"`，附加图片保留原标签（未设置时使用 `"附件图片"`）

---

## 六、限流与性能注意事项（给前端的协作建议）

### 6.1 限流（Throttling）

- 后端对谷子检索接口设置了**每分钟 60 次**的速率限制：
  - 作用范围：`GET /api/goods/`
  - 建议前端：
    - 做输入防抖（例如搜索框 300ms 防抖）。
    - 避免滚动时同时触发大量并发请求。

### 6.2 搜索与筛选使用建议

- 优先使用 **精确过滤参数**（`ip`、`characters`、`category`、`status`、`location`），减少模糊搜索范围。
- 搜索框建议映射到 `search` 参数，仅在确认输入后再发起请求（点回车 / 失焦）。

---

## 七、前端集成建议（示例流程）

1. **初始化加载**
   - 启动时请求：`GET /api/location/tree/`，将位置树缓存到 Pinia/Vuex，用于侧边栏展示和筛选。
   - 预加载基础数据：
     - `GET /api/ips/`：IP作品列表，用于筛选器
     - `GET /api/characters/`：角色列表，用于筛选器（可按需按IP过滤）
     - `GET /api/categories/tree/`：品类树（扁平列表），用于筛选器和树形展示
     - `GET /api/themes/`：主题列表，用于筛选器
   - 建议将这些数据缓存到前端状态管理，避免重复请求。

2. **云展柜列表页**
   - 使用 `GET /api/goods/`，根据筛选条件拼 query：
     - `ip` / `character` / `category` / `theme` / `status` / `status__in` / `location` / `search`。
   - 列表 Item 展示：
     - 主图：`main_photo`
     - 标题：`name`
     - 副标题：`ip.name + characters.map(c => c.name).join('、') + category.name`（多个角色用顿号连接）
     - 位置：`location_path`

3. **详情页**
   - 路由进入时，用 `id` 调用：`GET /api/goods/{id}/`。
   - 展示：
     - 主图 + `additional_photos` 做画廊
     - 右侧信息卡：`ip/characters/category/location_path/price/purchase_date/is_official/status/notes`。
     - `characters` 为数组，可展示多个角色标签或角色头像。

若你后续确定前端框架（如 Vue3 + Pinia），可以在此基础上再补一份前端接口封装示例（TypeScript 类型 + Axios 封装）。***

---

## 八、BGM 角色导入辅助接口

> 说明：本章节接口用于**从 Bangumi(BGM) API 拉取角色**并**批量写入本系统的 IP / Character 表**。  
> 这两个接口是**互相独立**的：搜索接口只调用外部 API，不改数据库；创建接口只操作本地数据库，不再调用外部 API。

> **鉴权说明**：本章节所有接口均需要登录，并在请求头携带 `Authorization: Bearer <access_token>`。

#### BGM Access Token 的来源（个人 Token 优先）

- **收藏者**：必须先在 `POST /api/auth/me/bgm-token/` 保存**自己的** Token，否则搜索/取角色接口返回
  `400 {"detail": "请先在个人中心填写 Bangumi Access Token 后再使用 Bangumi 功能", "code": "bgm_token_missing"}`；
- **管理员**：优先用个人 Token，未配置时回落到服务端 `BGM_ACCESS_TOKEN`（两者都没有时按匿名请求发送）；
- 个人 Token 的调用按用户限流 `bgm_personal = 30/minute`（`429` 表示超限）。

#### 导入归属（`/api/bgm/create-characters/`）

- **只有管理员可以导入**：收藏者（collector）与社团账号、匿名请求一律 `403`；
- 管理员：只写入/复用**官方 IP**，不会挂到用户的个人 IP 上（个人作品请用表单新建）；
- 导入时带的 BGM 封面会先转存到本站媒体目录再写入 IP（转存失败只跳过封面，不影响角色导入）；
- 个人账号如需建自己的作品，走 `POST /api/ips/`（`is_personal` 恒为个人）。

### 8.1 搜索 IP 作品并获取角色列表

- **URL**：`POST /api/bgm/search-characters/`
- **说明**：
  - 前端输入 IP 名称（如「崩坏：星穹铁道」），后端调用 BGM 官方 API 搜索条目并拉取其角色列表。
  - **不会**写入本地数据库，仅用于给前端展示「候选角色列表」，供用户勾选确认。
  - 若未找到对应作品，将返回 `404 Not Found`。

#### 请求体（JSON）

**基础示例（搜索所有类型）：**

```json
{
  "ip_name": "崩坏：星穹铁道"
}
```

**指定作品类型示例（仅搜索游戏）：**

```json
{
  "ip_name": "崩坏：星穹铁道",
  "subject_type": 4
}
```

字段说明：

| 字段名        | 类型    | 必填 | 说明                                                                 |
| ------------- | ------- | ---- | -------------------------------------------------------------------- |
| `ip_name`     | string  | 是   | IP 作品名，用于在 BGM 中搜索                                         |
| `subject_type`| integer | 否   | 作品类型筛选：`1`=书籍, `2`=动画, `3`=音乐, `4`=游戏, `6`=三次元/特摄。不传则搜索所有类型 |

#### 响应体（成功示例）

```json
{
  "ip_name": "崩坏：星穹铁道",
  "characters": [
    {
      "name": "流萤",
      "relation": "主角",
      "avatar": "https://lain.bgm.tv/pic/crt/l/xx/xx/12345.jpg"
    },
    {
      "name": "花火",
      "relation": "配角",
      "avatar": "https://lain.bgm.tv/pic/crt/l/yy/yy/67890.jpg"
    }
  ]
}
```

字段说明：

| 字段名        | 类型           | 说明                                      |
| ------------- | -------------- | ----------------------------------------- |
| `ip_name`     | string         | BGM 返回的作品显示名（优先中文名）        |
| `characters`  | array[object]  | 角色对象数组                              |
| `name`        | string         | 角色名（已解码 HTML 实体，如 `&amp;`）    |
| `relation`    | string         | 角色与作品关系：如「主角」「配角」「客串」 |
| `avatar`      | string         | 角色头像 URL（来自BGM API）。可以在后续创建角色时使用此URL作为角色头像  |

> 注意：
> - 后端会对 `relation` 做排序，返回结果中**主角在前、配角其后、客串/其他在最后**。
> - `avatar` 字段包含从 BGM API 获取的头像 URL。在创建角色时，可以将此 URL 传递给后端进行保存（见下方 8.2 接口说明）。
> - `subject_type` 参数用于在 BGM 中筛选特定类型的作品。例如，当搜索「原神」时，如果只想搜索游戏版本，可以传入 `subject_type: 4`；如果不传，则会搜索所有类型（可能包括动画、游戏等）。

#### 响应体（未找到示例）

```json
{
  "detail": "未找到与 'xxx' 相关的作品"
}
```

状态码：`404 Not Found`

---

### 8.2 根据角色列表批量创建 IP / 角色

- **URL**：`POST /api/bgm/create-characters/`
- **说明**：
  - **仅管理员可用**（个人账号 `403`；前台入口也只对管理员显示）；
  - 前端在「从 Bangumi 导入IP」弹窗勾选需要导入的角色后，将勾选结果回传给后端。
  - 后端会根据 `ip_name` 和 `character_name` 在本地数据库中**批量创建 IP 和角色**：
    - IP 不存在时：自动创建 `IP` 记录；
    - IP 已存在时：直接在该 IP 下创建角色；
    - 角色已存在（同一 IP 下同名角色）：跳过创建，返回 `already_exists`。
  - 该接口**不调用 BGM API**，只操作本地数据库。

#### 请求体（JSON）

**基础示例（不指定作品类型和头像）：**

```json
{
  "characters": [
    {
      "ip_name": "崩坏：星穹铁道",
      "character_name": "流萤"
    },
    {
      "ip_name": "崩坏：星穹铁道",
      "character_name": "花火"
    }
  ]
}
```

**指定作品类型和头像URL示例（推荐）：**

```json
{
  "characters": [
    {
      "ip_name": "崩坏：星穹铁道",
      "character_name": "流萤",
      "subject_type": 4,
      "avatar": "https://lain.bgm.tv/pic/crt/l/xx/xx/12345.jpg"
    },
    {
      "ip_name": "崩坏：星穹铁道",
      "character_name": "花火",
      "subject_type": 4,
      "avatar": "https://lain.bgm.tv/pic/crt/l/yy/yy/67890.jpg"
    }
  ]
}
```

字段说明：

| 字段名              | 类型            | 必填 | 说明                                  |
| ------------------- | --------------- | ---- | ------------------------------------- |
| `characters`        | array[object]   | 是   | 待创建的角色列表                      |
| `ip_name`           | string          | 是   | IP 作品名，对应 `IP.name`            |
| `character_name`    | string          | 是   | 角色名，对应 `Character.name`        |
| `subject_type`      | integer         | 否   | 作品类型：`1`=书籍, `2`=动画, `3`=音乐, `4`=游戏, `6`=三次元/特摄。可选，创建新 IP 时使用；如果 IP 已存在但 `subject_type` 为空，且提供了此字段，则更新 IP 的 `subject_type` |
| `avatar`            | string          | 否   | 角色头像 URL。可以是 BGM API 返回的头像 URL（如 `https://lain.bgm.tv/pic/crt/l/xx/xx/12345.jpg`）或其他外部 URL。如果角色已存在且没有头像，会更新头像；如果角色已存在且有头像，则不会覆盖 |

> 约束 / 行为：
> - 使用模型约束 `unique_together (ip, name)` 保证**同一 IP 下角色名唯一**；
> - 对于已存在的 (ip, name) 组合，接口会返回 `already_exists`，不会抛异常；
> - 性别 `gender` 当前由后端默认处理：默认 `female`；
> - 头像 `avatar`：
>   - 如果创建新角色时提供了 `avatar`，会保存该URL；
>   - 如果角色已存在且当前没有头像，会更新头像；
>   - 如果角色已存在且已有头像，则不会覆盖现有头像（保持现有头像不变）；
>   - 可以从 8.1 接口（搜索角色）返回的结果中获取 `avatar` 字段并传递给此接口。
> - `subject_type` 字段：如果创建新 IP 时提供了此字段，会在创建 IP 时设置作品类型；如果 IP 已存在但 `subject_type` 为 `null`，且提供了此字段，则更新 IP 的 `subject_type`。

#### 响应体（成功示例）

```json
{
  "created": 2,
  "skipped": 1,
  "details": [
    {
      "ip_name": "崩坏：星穹铁道",
      "character_name": "流萤",
      "status": "created",
      "ip_id": 1,
      "character_id": 5
    },
    {
      "ip_name": "崩坏：星穹铁道",
      "character_name": "花火",
      "status": "created",
      "ip_id": 1,
      "character_id": 6
    },
    {
      "ip_name": "崩坏：星穹铁道",
      "character_name": "景元",
      "status": "already_exists",
      "ip_id": 1,
      "character_id": 3
    }
  ]
}
```

字段说明：

| 字段名           | 类型          | 说明                                       |
| ---------------- | ------------- | ------------------------------------------ |
| `created`        | integer       | 本次**新创建**的角色数量                   |
| `skipped`        | integer       | 因已存在而被跳过的角色数量                 |
| `details`        | array[object] | 每个请求角色的处理结果明细                 |
| `status`         | string        | `created` / `already_exists` / `error`     |
| `ip_id`          | integer       | 对应 `IP` 记录的主键 ID                    |
| `character_id`   | integer       | 对应 `Character` 记录的主键 ID（若有）     |
| `error`          | string        | 当 `status="error"` 时返回错误信息         |

#### 错误示例

```json
{
  "characters": [
    {
      "ip_name": [
        "This field may not be blank."
      ]
    }
  ]
}
```

状态码：`400 Bad Request`（请求体验证失败，如字段缺失/为空等）

---

### 8.3 搜索 IP 作品列表（两步搜索第一步）

- **URL**：`POST /api/bgm/search-subjects/`
- **说明**：
  - 通过关键字搜索 BGM 上相关的 IP 作品列表，获取作品 ID 和基本信息。
  - 作为两步搜索的第一步，搜索结果中的作品 ID 可用于第二步（8.4）获取角色。
  - **不会**写入本地数据库，仅用于前端展示候选作品列表。
  - 与 8.1 接口的区别：8.1 直接搜索作品并一起返回角色列表；本接口只搜索作品列表（不含角色），适用于需要先让用户选择作品的场景。

#### 请求体（JSON）

```json
{
  "keyword": "崩坏",
  "subject_type": 4
}
```

字段说明：

| 字段名         | 类型    | 必填 | 说明                                                                 |
| -------------- | ------- | ---- | -------------------------------------------------------------------- |
| `keyword`      | string  | 是   | 搜索关键词，例如：`崩坏`                                             |
| `subject_type` | integer | 否   | 作品类型筛选：`1`=书籍, `2`=动画, `3`=音乐, `4`=游戏, `6`=三次元/特摄。不传则搜索所有类型 |

#### 响应示例

```json
{
  "subjects": [
    {
      "id": 12345,
      "name": "崩坏：星穹铁道",
      "name_cn": "崩坏：星穹铁道",
      "type": 4,
      "type_name": "游戏",
      "image": "https://lain.bgm.tv/pic/cover/l/xx/xx/12345.jpg"
    },
    {
      "id": 67890,
      "name": "崩坏3",
      "name_cn": "崩坏3",
      "type": 4,
      "type_name": "游戏",
      "image": "https://lain.bgm.tv/pic/cover/l/yy/yy/67890.jpg"
    }
  ]
}
```

字段说明：

| 字段名     | 类型           | 说明                                      |
| ---------- | -------------- | ----------------------------------------- |
| `subjects` | array[object]  | 作品列表                                  |
| `id`       | integer        | BGM 作品 ID，用于第二步调用                |
| `name`     | string         | 作品原名                                  |
| `name_cn`  | string         | 作品中文名，可能为空                      |
| `type`     | integer        | 作品类型代码：`1`=书籍, `2`=动画, `3`=音乐, `4`=游戏, `6`=三次元/特摄 |
| `type_name`| string         | 作品类型名称，如：`"游戏"`、`"动画"`      |
| `image`    | string         | 作品封面图 URL，可能为空                  |

---

### 8.4 根据 BGM 作品 ID 获取角色列表（两步搜索第二步）

- **URL**：`POST /api/bgm/get-characters-by-id/`
- **说明**：
  - 根据在 8.3 接口中选定的 BGM 作品 ID，获取该作品下的全部角色信息。
  - 作为两步搜索的第二步，返回的角色列表可供用户勾选导入（使用 8.2 接口）。
  - **不会**写入本地数据库。

#### 请求体（JSON）

```json
{
  "subject_id": 12345
}
```

字段说明：

| 字段名       | 类型    | 必填 | 说明              |
| ------------ | ------- | ---- | ----------------- |
| `subject_id` | integer | 是   | BGM 作品 ID       |

#### 响应示例

```json
{
  "subject_id": 12345,
  "subject_name": "崩坏：星穹铁道",
  "characters": [
    {
      "name": "流萤",
      "relation": "主角",
      "avatar": "https://lain.bgm.tv/pic/crt/l/xx/xx/12345.jpg"
    },
    {
      "name": "花火",
      "relation": "配角",
      "avatar": "https://lain.bgm.tv/pic/crt/l/yy/yy/67890.jpg"
    }
  ]
}
```

字段说明：

| 字段名         | 类型           | 说明                                      |
| -------------- | -------------- | ----------------------------------------- |
| `subject_id`   | integer        | BGM 作品 ID                               |
| `subject_name` | string         | 作品名称                                  |
| `characters`   | array[object]  | 角色对象数组，字段同 8.1 的 `characters`  |
| `name`         | string         | 角色名（已解码 HTML 实体）                |
| `relation`     | string         | 角色与作品关系：如「主角」「配角」「客串」 |
| `avatar`       | string         | 角色头像 URL                              |

> 注意：与 8.1 接口返回的角色列表格式相同，角色按关系排序（主角在前、配角其后、客串/其他在最后）。头像 URL 可在后续创建角色时（8.2 接口）使用。

#### 响应体（未找到示例）

```json
{
  "detail": "未找到ID为 99999 的作品"
}
```

状态码：`404 Not Found`

---

### 8.5 推荐的前端使用流程（简版）

#### 方式一：一步搜索（使用 8.1）

1. 用户在前端输入 IP 名称并点击「搜索 BGM」：
   - 调用 `POST /api/bgm/search-characters/` 获取候选角色列表（包含角色名、关系、头像URL等信息）。
2. 前端展示从 BGM 返回的角色列表，用户勾选需要导入的角色：
   - 将勾选结果映射为包含 `ip_name`、`character_name`、`avatar`（可选）的数组。
   - **推荐**：将 BGM 返回的 `avatar` URL 也一起传递，这样创建的角色会自动包含头像。
3. 用户点击「确认导入」：
   - 调用 `POST /api/bgm/create-characters/`，传递角色信息（包含头像URL）；
   - 导入完成后，前端可以根据返回的 `ip_id` / `character_id` 刷新本地 `IP` / `Character` 列表或直接追加。

> **完整示例**：
> 
> 假设从 8.1 接口返回的角色列表为：
> ```json
> {
>   "ip_name": "崩坏：星穹铁道",
>   "characters": [
>     {
>       "name": "流萤",
>       "relation": "主角",
>       "avatar": "https://lain.bgm.tv/pic/crt/l/xx/xx/12345.jpg"
>     }
>   ]
> }
> ```
>

#### 方式二：两步搜索（使用 8.3 + 8.4）

1. 用户在前端输入关键词并点击「搜索 BGM」：
   - 调用 `POST /api/bgm/search-subjects/`（8.3），获取候选作品列表（包含作品ID）。
2. 用户从候选作品列表中选择目标作品：
   - 调用 `POST /api/bgm/get-characters-by-id/`（8.4），传入选定的 `subject_id` 获取角色列表。
3. 前端展示从 BGM 返回的角色列表，用户勾选需要导入的角色：
   - 将勾选结果映射为包含 `ip_name`、`character_name`、`avatar`（可选）的数组。
   - **推荐**：将 BGM 返回的 `avatar` URL 也一起传递。
4. 用户点击「确认导入」：
   - 调用 `POST /api/bgm/create-characters/`（8.2），传递角色信息（包含头像URL）；
   - 导入完成后，前端可以根据返回的 `ip_id` / `character_id` 刷新本地 `IP` / `Character` 列表或直接追加。

> 两种方式的对比：
> - **方式一（一步搜索）**：接口少、流程短，适合 IP 名称明确且搜索结果精确的场景。
> - **方式二（两步搜索）**：灵活性更高，适合 IP 名称可能模糊匹配到多个作品时，让用户先确认具体是哪个作品再拉取角色。

---

## 九、展柜 API（自定义展示功能）

展柜功能用于自定义展示谷子，与 `GET /api/goods/` 接口的区别在于：
- `GET /api/goods/`：显示**所有谷子**，用于检索和管理所有资产
- 展柜功能：只显示**用户选择加入展柜的谷子**，用于自定义展示特定谷子

展柜采用结构：**展柜 → 谷子**

> **鉴权说明**：本章节所有接口均需要登录，并在请求头携带 `Authorization: Bearer <access_token>`。  
> 普通用户仅能管理自己创建的展柜；公开展柜在满足 `is_public=true` 时对其它登录用户只读可见；管理员可查看所有展柜。***

> **补充说明**：标准的 `GET /api/showcases/` 端点（由 DRF Router 自动注册）也可使用，返回当前用户自己的展柜与公开展柜（需要登录）。以下推荐使用语义更明确的公共/私有拆分接口。

### 9.1 展柜 CRUD 接口

#### 9.1.1 获取展柜列表（公共/私有）

本系统将展柜列表拆分为两个独立接口：

1. **公共展柜**：`GET /api/showcases/public/`
   - **说明**：获取所有**已公开**的展柜列表，随机返回 10 条。无需登录即可访问。
   - **无分页**，不支持 `page` / `page_size` 参数。
   
2. **私有展柜**：`GET /api/showcases/private/`
   - **说明**：获取**当前登录用户**的所有展柜列表（包含公开和私有）。需要登录。
   - **支持分页**，详见下方参数。

##### 查询参数（全部可选，仅私有接口有效）

| 参数名      | 类型 | 说明                                      |
| ----------- | ---- | ----------------------------------------- |
| `page`      | int  | 分页页码，从 1 开始，例如 `?page=1`       |
| `page_size` | int  | 每页数量，默认 20 条，最大 100 条          |

##### 公共展柜响应示例（无分页）

```json
{
  "results": [
    {
      "id": "a1b2c3d4-e5f6-7890-abcd-ef1234567890",
      "name": "我的收藏展柜",
      "description": "展示我最喜欢的谷子",
      "cover_image": "https://cdn.example.com/showcases/covers/xxx.jpg",
      "preview_photos": [
        "https://cdn.example.com/goods/main/1.jpg",
        "https://cdn.example.com/goods/main/2.jpg",
        "https://cdn.example.com/goods/main/3.jpg",
        "https://cdn.example.com/goods/main/4.jpg"
      ],
      "order": 0,
      "created_at": "2024-09-21T10:00:00Z"
    },
    {
      "id": "b2c3d4e5-f6a7-8901-bcde-f23456789012",
      "name": "星铁主题展柜",
      "description": "崩坏：星穹铁道相关谷子",
      "cover_image": null,
      "preview_photos": [],
      "order": 1000,
      "created_at": "2024-09-22T10:00:00Z"
    }
  ]
}
```

**字段说明**：
- `id`：展柜 UUID，用于后续操作
- `name`：展柜名称
- `description`：展柜描述（可选）
- `cover_image`：封面图片 URL（可选）
- `preview_photos`：该展柜下**前四个谷子**的主图地址列表（最多 4 个）。列表元素为 URL 字符串；若展柜下无谷子或这些谷子未设置主图，则可能为空数组 `[]`
- `order`：排序值，值越小越靠前
- `created_at`：创建时间

---

#### 9.1.2 获取展柜详情

- **URL**：`GET /api/showcases/{id}/`
- **说明**：获取单个展柜的详细信息，包含所有分类和谷子。

##### 路径参数

| 参数名 | 类型 | 说明            |
| ------ | ---- | --------------- |
| `id`   | UUID | 展柜主键 `id`   |

##### 响应示例

```json
{
  "id": "a1b2c3d4-e5f6-7890-abcd-ef1234567890",
  "name": "我的收藏展柜",
  "description": "展示我最喜欢的谷子",
  "cover_image": "https://cdn.example.com/showcases/covers/xxx.jpg",
  "order": 0,
  "is_public": true,
  "showcase_goods": [
    {
      "id": "e5f6a7b8-c9d0-1234-ef56-567890123456",
      "goods": {
        "id": "e4c1cb33-5cd3-4f94-bfc7-9de0b99f5a10",
        "name": "流萤花火双人立牌",
        "ip": {
          "id": 1,
          "name": "崩坏：星穹铁道",
          "subject_type": 4
        },
        "characters": [
          {
            "id": 5,
            "name": "流萤",
            "ip": {
              "id": 1,
              "name": "崩坏：星穹铁道",
              "subject_type": 4
            },
            "avatar": null,
            "gender": "female"
          }
        ],
        "category": {
          "id": 2,
          "name": "立牌"
        },
        "theme": null,
        "location_path": "卧室/书桌左侧柜子/第一层",
        "main_photo": "https://cdn.example.com/goods/main/xxx.jpg",
        "status": "in_cabinet",
        "quantity": 1,
        "is_official": true,
        "order": 0
      },
      "order": 0,
      "notes": "最喜欢的立牌",
      "created_at": "2024-09-21T10:00:00Z",
      "updated_at": "2024-09-21T10:00:00Z"
    }
  ],
  "created_at": "2024-09-21T10:00:00Z",
  "updated_at": "2024-09-21T10:00:00Z"
}
```

**字段说明**：
- `showcase_goods`：展柜中的所有谷子关联列表，包含完整的谷子信息（使用 `GoodsListSerializer`）

---

#### 9.1.3 创建展柜

- **URL**：`POST /api/showcases/`
- **说明**：创建新展柜。

##### 请求体（JSON）

```json
{
  "name": "我的收藏展柜",
  "description": "展示我最喜欢的谷子",
  "cover_image": null,
  "is_public": true
}
```

##### 字段说明

| 字段名        | 类型    | 必填 | 说明                                      |
| ------------- | ------- | ---- | ----------------------------------------- |
| `name`        | string  | 是   | 展柜名称，最大长度200字符                 |
| `description` | string  | 否   | 展柜描述                                  |
| `cover_image` | file    | 否   | 封面图片，支持 `multipart/form-data` 上传 |
| `is_public`   | boolean | 否   | 是否公开，默认 `true`                     |

> **封面图片说明**：
> - 如果使用 JSON 格式，`cover_image` 字段暂不支持（需后续单独上传）
> - 如果使用 `multipart/form-data` 格式，可以同时上传封面图片，后台会自动压缩到约 300KB 以下

#### 9.1.3.1 展柜封面上传 / 更新接口

- **URL**：`POST /api/showcases/{id}/upload-cover-image/`
- **请求方式**：`multipart/form-data`
- **字段**：`cover_image`（文件，必填）
- **说明**：独立上传或更新展柜封面，后台会自动压缩到约 300KB 以下（若需要）。

示例（form-data）：

```
cover_image: <file>
```

响应：返回更新后的展柜详情（同 9.1.2）。

##### 响应

返回创建后的展柜详情（同 9.1.2）。

---

#### 9.1.4 更新展柜

- **URL**：`PUT /api/showcases/{id}/`（完整更新）
- **URL**：`PATCH /api/showcases/{id}/`（部分更新）
- **说明**：更新展柜信息。

##### 路径参数

| 参数名 | 类型 | 说明            |
| ------ | ---- | --------------- |
| `id`   | UUID | 展柜主键 `id`   |

##### 请求体（JSON）

**完整更新（PUT）**：

```json
{
  "name": "我的收藏展柜（更新）",
  "description": "更新后的描述",
  "is_public": true
}
```

**部分更新（PATCH）**：

```json
{
  "description": "更新后的描述"
}
```

##### 字段说明

| 字段名        | 类型    | 必填 | 说明                                      |
| ------------- | ------- | ---- | ----------------------------------------- |
| `name`        | string  | 否   | 展柜名称，最大长度200字符（PUT 必填，PATCH 可选） |
| `description` | string  | 否   | 展柜描述（PUT 可选，PATCH 可选）          |
| `cover_image` | file    | 否   | 封面图片，支持 `multipart/form-data` 上传 |
| `is_public`   | boolean | 否   | 是否公开（PUT 可选，PATCH 可选）          |

##### 响应

返回更新后的展柜详情（同 9.1.2）。

---

#### 9.1.5 删除展柜

- **URL**：`DELETE /api/showcases/{id}/`
- **说明**：删除指定的展柜。删除展柜时，会**级联删除所有谷子关联**。

##### 路径参数

| 参数名 | 类型 | 说明            |
| ------ | ---- | --------------- |
| `id`   | UUID | 展柜主键 `id`   |

##### 删除行为说明

1. **级联删除**：删除展柜时，会同时删除该展柜下的所有谷子关联（`ShowcaseGoods`）
2. **不影响谷子**：删除展柜不会删除谷子本身（`Goods` 记录），只是移除了展柜关联
3. **事务保护**：删除操作在数据库事务中执行，确保原子性

##### 响应

- **成功**：返回 `204 No Content`
- **失败**：`404 Not Found`（展柜不存在）

---

### 9.2 展柜谷子管理接口

#### 9.2.1 获取展柜中的所有谷子

- **URL**：`GET /api/showcases/{id}/goods/`
- **说明**：获取指定展柜中的所有谷子。

##### 路径参数

| 参数名 | 类型 | 说明            |
| ------ | ---- | --------------- |
| `id`   | UUID | 展柜主键 `id`   |

##### 响应示例

```json
[
  {
    "id": "e5f6a7b8-c9d0-1234-ef56-567890123456",
    "goods": {
      "id": "e4c1cb33-5cd3-4f94-bfc7-9de0b99f5a10",
      "name": "流萤花火双人立牌",
      "user": {
        "id": 1,
        "username": "test1"
      },
      "ip": {
        "id": 1,
        "name": "崩坏：星穹铁道",
        "subject_type": 4
      },
      "characters": [
        {
          "id": 5,
          "name": "流萤",
          "ip": {
            "id": 1,
            "name": "崩坏：星穹铁道",
            "subject_type": 4
          },
          "avatar": null,
          "gender": "female"
        }
      ],
      "category": {
        "id": 2,
        "name": "立牌"
      },
      "theme": null,
      "location_path": "卧室/书桌左侧柜子/第一层",
      "main_photo": "https://cdn.example.com/goods/main/xxx.jpg",
      "status": "in_cabinet",
      "quantity": 1,
      "is_official": true,
      "order": 0
    },
    "order": 0,
    "notes": "最喜欢的立牌",
    "created_at": "2024-09-21T10:00:00Z",
    "updated_at": "2024-09-21T10:00:00Z"
  }
]
```

**字段说明**：
- `goods`：完整的谷子信息（使用 `GoodsListSerializer`）
- `order`：在分类内的排序值
- `notes`：在展柜中的备注

**使用示例**：
- 获取展柜中的所有谷子：`GET /api/showcases/{id}/goods/`

---

#### 9.2.2 添加谷子到展柜

- **URL**：`POST /api/showcases/{id}/add-goods/`
- **说明**：将谷子添加到展柜中。同一谷子在同一展柜中只能出现一次。

##### 路径参数

| 参数名 | 类型 | 说明            |
| ------ | ---- | --------------- |
| `id`   | UUID | 展柜主键 `id`   |

##### 请求体（JSON）

```json
{
  "goods_id": "e4c1cb33-5cd3-4f94-bfc7-9de0b99f5a10",
  "notes": "最喜欢的立牌"
}
```

##### 字段说明

| 字段名       | 类型   | 必填 | 说明                                    |
| ------------ | ------ | ---- | --------------------------------------- |
| `goods_id`   | UUID   | 是   | 谷子ID                                  |
| `notes`      | string | 否   | 备注，在展柜中的特殊说明                 |

##### 约束说明

- 同一谷子在同一展柜中只能出现一次
- 如果谷子不存在，会返回 `404 Not Found`

##### 响应示例

**成功响应**：

```json
{
  "id": "e5f6a7b8-c9d0-1234-ef56-567890123456",
  "goods": {
    "id": "e4c1cb33-5cd3-4f94-bfc7-9de0b99f5a10",
    "name": "流萤花火双人立牌",
    ...
  },
  "order": -1000,
  "notes": "最喜欢的立牌",
  "created_at": "2024-09-21T10:00:00Z",
  "updated_at": "2024-09-21T10:00:00Z"
}
```

**错误响应**：

```json
{
  "detail": "该谷子已在此展柜中"
}
```

状态码：`400 Bad Request`

---

#### 9.2.3 从展柜移除谷子

- **URL**：`POST /api/showcases/{id}/remove-goods/`
- **说明**：从展柜中移除指定的谷子。移除操作不会删除谷子本身，只是移除了展柜关联。

##### 路径参数

| 参数名 | 类型 | 说明            |
| ------ | ---- | --------------- |
| `id`   | UUID | 展柜主键 `id`   |

##### 请求体（JSON）

```json
{
  "goods_id": "e4c1cb33-5cd3-4f94-bfc7-9de0b99f5a10"
}
```

##### 字段说明

| 字段名     | 类型 | 必填 | 说明   |
| ---------- | ---- | ---- | ------ |
| `goods_id` | UUID | 是   | 谷子ID |

##### 响应示例

**成功响应**：

```json
{
  "detail": "已从展柜移除"
}
```

**错误响应**：

```json
{
  "detail": "该谷子不在此展柜中"
}
```

状态码：`404 Not Found`

---

#### 9.2.4 移动展柜中谷子的位置

- **URL**：`POST /api/showcases/{id}/move-goods/`
- **说明**：移动展柜中谷子的位置。使用稀疏排序算法，性能高效。

##### 路径参数

| 参数名 | 类型 | 说明            |
| ------ | ---- | --------------- |
| `id`   | UUID | 展柜主键 `id`   |

##### 请求体（JSON）

**展柜内移动**：

```json
{
  "goods_id": "e4c1cb33-5cd3-4f94-bfc7-9de0b99f5a10",
  "anchor_goods_id": "f5a6b7c8-d9e0-2345-fa67-678901234567",
  "position": "before"
}
```

##### 字段说明

| 字段名            | 类型   | 必填 | 说明                                                                 |
| ----------------- | ------ | ---- | -------------------------------------------------------------------- |
| `goods_id`        | UUID   | 是   | 要移动的谷子ID                                                       |
| `anchor_goods_id` | UUID   | 是   | 锚点谷子ID（即要移动到哪个谷子的前面或后面）                         |
| `position`        | string | 是   | 移动位置：`before`（之前）/ `after`（之后）                          |

##### 逻辑示例

假设展柜中的顺序为：A(order=10) -> B(order=20) -> C(order=30)。

**操作1**：将 C 移动到 A 之前  
请求：`POST /api/showcases/{id}/move-goods/`，Body: `{"goods_id": "{C_ID}", "anchor_goods_id": "{A_ID}", "position": "before"}`  
结果：C 插入到 A 之前，新顺序：C -> A -> B

**操作2**：将 A 移动到 B 之后  
请求：`POST /api/showcases/{id}/move-goods/`，Body: `{"goods_id": "{A_ID}", "anchor_goods_id": "{B_ID}", "position": "after"}`  
结果：A 移动到 B 之后，新顺序：B -> A -> C

##### 响应示例

```json
{
  "detail": "排序更新成功",
  "id": "e5f6a7b8-c9d0-1234-ef56-567890123456",
  "new_order": 105
}
```

**字段说明**：
- `detail`：操作结果描述
- `id`：移动的展柜谷子关联ID
- `new_order`：新的排序值

---

### 9.4 展柜功能使用建议

#### 9.4.1 前端集成流程

1. **创建展柜**
   - 用户创建新展柜：`POST /api/showcases/`
   - 创建后可以上传封面图片（可选）

2. **添加谷子**
   - 从谷子列表中选择谷子添加到展柜：`POST /api/showcases/{id}/add-goods/`

3. **管理展柜**
   - 查看展柜详情：`GET /api/showcases/{id}/`（包含所有谷子）
   - 查看展柜中的谷子：`GET /api/showcases/{id}/goods/`
   - 移动谷子位置：`POST /api/showcases/{id}/move-goods/`（支持拖拽排序）
   - 移除谷子：`POST /api/showcases/{id}/remove-goods/`

#### 9.4.2 与现有功能的对比

| 功能 | 现有 Goods 接口 | 展柜功能 |
|------|----------------|---------|
| 数据范围 | 所有谷子 | 用户选择的谷子 |
| 组织方式 | 按 IP/角色/品类等维度筛选 | 按展柜组织 |
| 用途 | 检索和管理所有资产 | 自定义展示特定谷子 |
| 排序 | 全局排序 | 展柜内排序 |

#### 9.4.3 典型使用场景

- **主题展柜**：创建一个"星铁主题展柜"，将相关谷子添加到展柜
- **收藏展柜**：创建一个"我的收藏展柜"，将最喜欢的谷子添加进去
- **展示展柜**：创建一个公开展柜，用于向他人展示自己的收藏
---

## 十、Admin 后台管理 API

Admin 后台管理接口用于管理员进行用户和角色的管理。所有接口需要登录且仅限 `Admin` 角色访问。

> **鉴权说明**：本章节所有接口均需要登录，并在请求头携带 `Authorization: Bearer <access_token>`。  
> 调用者 `role.name` 必须为 `"admin"`，否则返回 `403 Forbidden`。***

### 10.1 用户管理 CRUD 接口

#### 10.1.1 获取用户列表

- **URL**：`GET /api/admin/users/`
- **说明**：分页获取所有用户列表。

##### 查询参数（全部可选）

| 参数名      | 类型 | 说明                                    |
| ----------- | ---- | --------------------------------------- |
| `page`      | int  | 分页页码，从 1 开始                      |
| `page_size` | int  | 每页数量，默认 20 条，最大 100 条         |

##### 响应示例（分页）

```json
{
  "count": 42,
  "next": "http://example.com/api/admin/users/?page=2",
  "previous": null,
  "results": [
    {
      "id": 1,
      "username": "test1",
      "role": {
        "id": 1,
        "name": "Admin",
        "created_at": "2024-01-01T00:00:00Z"
      },
      "is_active": true,
      "created_at": "2024-01-01T00:00:00Z",
      "updated_at": "2024-09-21T10:00:00Z"
    },
    {
      "id": 2,
      "username": "user2",
      "role": {
        "id": 2,
        "name": "User",
        "created_at": "2024-01-01T00:00:00Z"
      },
      "is_active": true,
      "created_at": "2024-01-02T00:00:00Z",
      "updated_at": "2024-09-20T10:00:00Z"
    }
  ]
}
```

**字段说明**：

| 字段名       | 类型    | 说明                             |
| ------------ | ------- | -------------------------------- |
| `id`         | int     | 用户 ID                          |
| `username`   | string  | 用户名                           |
| `role`       | object  | 角色对象，包含 `id`、`name`、`created_at` |
| `is_active`  | boolean | 是否启用，`false` 表示已停用     |
| `created_at` | string  | 创建时间 (ISO 8601)              |
| `updated_at` | string  | 更新时间 (ISO 8601)              |

---

#### 10.1.2 获取用户详情

- **URL**：`GET /api/admin/users/{id}/`
- **说明**：获取单个用户的详细信息。

##### 路径参数

| 参数名 | 类型 | 说明            |
| ------ | ---- | --------------- |
| `id`   | int  | 用户主键 `id`   |

##### 响应示例

同 10.1.1 列表中单个对象。

---

#### 10.1.3 创建用户

- **URL**：`POST /api/admin/users/`
- **说明**：创建新用户。密码会自动哈希存储，接口永不返回明文密码。

##### 请求体（JSON）

```json
{
  "username": "newuser",
  "password": "12345678",
  "role_id": 2
}
```

##### 字段说明

| 字段名     | 类型   | 必填 | 说明                     |
| ---------- | ------ | ---- | ------------------------ |
| `username` | string | 是   | 登录用户名，必须唯一     |
| `password` | string | 是   | 登录密码，最少 6 位      |
| `role_id`  | int    | 是   | 所属角色 ID              |

##### 响应

返回创建后的用户详情（同 10.1.2），状态码 `201 Created`。

---

#### 10.1.4 更新用户

- **URL**：`PUT /api/admin/users/{id}/`（完整更新）
- **URL**：`PATCH /api/admin/users/{id}/`（部分更新）
- **说明**：更新用户信息，可修改角色、启用状态和密码。不提供DELETE：请使用 PATCH 将 `is_active` 设为 `false` 停用账号。

##### 路径参数

| 参数名 | 类型 | 说明            |
| ------ | ---- | --------------- |
| `id`   | int  | 用户主键 `id`   |

##### 请求体（JSON）

**完整更新（PUT）**：

```json
{
  "role_id": 2,
  "is_active": true,
  "password": "newpassword123"
}
```

**部分更新（PATCH）**：

```json
{
  "is_active": false
}
```

##### 字段说明

| 字段名     | 类型    | 必填 | 说明                                    |
| ---------- | ------- | ---- | --------------------------------------- |
| `role_id`  | int     | 否   | 角色 ID                                 |
| `is_active`| boolean | 否   | 是否启用，`false` 表示停用该账号        |
| `password` | string  | 否   | 新密码（最轻 6 位）。不传则不修改密码   |

##### 响应

返回更新后的用户详情（同 10.1.2）。

---

### 10.2 角色枚举

- **URL**：`GET /api/admin/roles/`
- **说明**：获取所有角色的列表，供后台分配用户角色时下拉使用。只读接口。

##### 响应示例

```json
[
  {
    "id": 1,
    "name": "Admin",
    "created_at": "2024-01-01T00:00:00Z"
  },
  {
    "id": 2,
    "name": "User",
    "created_at": "2024-01-01T00:00:00Z"
  }
]
```

**字段说明**：

| 字段名       | 类型   | 说明         |
| ------------ | ------ | ------------ |
| `id`         | int    | 角色 ID      |
| `name`       | string | 角色名称     |
| `created_at` | string | 创建时间     |

---

### 10.3 BGM 同步管理

BGM 同步为管理员提供自动/手动从 Bangumi 拉取并同步角色数据的能力。所有接口仅限 `Admin` 角色访问。

#### 10.3.1 BGM 同步配置

- **URL**：`GET /api/admin/bgm-sync/settings/`（读取）
- **URL**：`PUT /api/admin/bgm-sync/settings/`（完整更新）
- **URL**：`PATCH /api/admin/bgm-sync/settings/`（部分更新）
- **说明**：读取或更新 BGM 自动同步的全局配置（单例模式）。所有字段均为可选。

##### GET 响应示例

```json
{
  "auto_sync_enabled": false,
  "frequency": "weekly",
  "last_run_at": null,
  "next_run_at": null,
  "concurrency_limit": 1,
  "request_interval_ms": 1500,
  "updated_at": "2025-06-28T12:00:00Z",
  "bound_ip_count": 10
}
```

**字段说明**：

| 字段名 | 类型 | 说明 |
| ------ | ---- | ---- |
| `auto_sync_enabled` | boolean | 是否启用自动同步 |
| `frequency` | string | 同步频率：`"daily"` / `"every_3_days"` / `"weekly"` |
| `last_run_at` | datetime | 上次同步时间（`null` 表示从未运行） |
| `next_run_at` | datetime | 下次计划同步时间 |
| `concurrency_limit` | integer | 并发限制（保留字段） |
| `request_interval_ms` | integer | BGM API 请求间隔（毫秒） |
| `updated_at` | datetime | 配置更新时间 |
| `bound_ip_count` | integer | 已绑定 BGM 作品的 IP 数量（只读） |

##### 更新请求体（JSON）

```json
{
  "auto_sync_enabled": true,
  "frequency": "daily",
  "concurrency_limit": 2,
  "request_interval_ms": 1000
}
```

`auto_sync_enabled` 设为 `true` 时，`next_run_at` 会被立即设置为当前时间（下次调度 tick 触发）；设为 `false` 时清除 `next_run_at`。修改 `frequency` 会自动重新计算 `next_run_at`。

##### 响应

返回更新后的配置（同 GET 响应）。

---

#### 10.3.2 手动触发同步

- **URL**：`POST /api/admin/bgm-sync/run-now/`
- **说明**：立即在后台线程中触发一次 BGM 同步任务，遍历所有已绑定 BGM 作品的 IP 并同步角色。

##### 请求体

无（空请求体）。

##### 响应示例

```json
{
  "id": 1,
  "trigger": "manual",
  "status": "running",
  "started_at": "2025-06-28T12:00:00Z",
  "finished_at": null,
  "triggered_by": "admin",
  "total_ips": 10,
  "success_count": 0,
  "failed_count": 0,
  "skipped_count": 0,
  "created_total": 0,
  "linked_total": 0,
  "duration_ms": null,
  "error_message": null
}
```

**字段说明**：

| 字段名 | 类型 | 说明 |
| ------ | ---- | ---- |
| `id` | integer | 任务 ID |
| `trigger` | string | `"manual"`（手动）或 `"scheduled"`（定时） |
| `status` | string | `"running"` / `"succeeded"` / `"partial"` / `"failed"` / `"cancelled"` |
| `started_at` | datetime | 开始时间 |
| `finished_at` | datetime | 结束时间（正在运行时为 `null`） |
| `triggered_by` | string | 触发者的用户名 |
| `total_ips` | integer | 待处理的 IP 数量 |
| `success_count` | integer | 成功数 |
| `failed_count` | integer | 失败数 |
| `skipped_count` | integer | 跳过数 |
| `created_total` | integer | 新建角色数 |
| `linked_total` | integer | 回填 BGM ID 数 |
| `duration_ms` | integer | 持续毫秒数（正在运行时为 `null`） |
| `error_message` | string | 错误信息（无错误时为 `null`） |

**错误**：如果已有正在运行的任务，返回 `409 Conflict`，`{"detail": "已有同步任务在执行中"}`。

---

#### 10.3.3 同步任务历史列表

- **URL**：`GET /api/admin/bgm-sync/jobs/`
- **说明**：分页查看 BGM 同步任务的历史记录。

##### 查询参数（全部可选）

| 参数名 | 类型 | 说明 |
| ------ | ---- | ---- |
| `status` | string | 按状态精确过滤 |
| `status__in` | string | 多状态过滤，逗号分隔 |
| `trigger` | string | 按触发方式过滤 |
| `trigger__in` | string | 多触发方式过滤，逗号分隔 |
| `started_at__gte` | date | 开始时间下界 |
| `started_at__lte` | date | 开始时间上界 |

##### 响应示例（分页）

```json
{
  "count": 20,
  "next": "http://example.com/api/admin/bgm-sync/jobs/?page=2",
  "previous": null,
  "results": [
    {
      "id": 1,
      "trigger": "manual",
      "status": "succeeded",
      "started_at": "2025-06-28T12:00:00Z",
      "finished_at": "2025-06-28T12:05:00Z",
      "triggered_by": "admin",
      "total_ips": 10,
      "success_count": 8,
      "failed_count": 1,
      "skipped_count": 1,
      "created_total": 15,
      "linked_total": 3,
      "duration_ms": 300000,
      "error_message": null
    }
  ]
}
```

字段同 10.3.2 响应。

---

#### 10.3.4 同步任务详情

- **URL**：`GET /api/admin/bgm-sync/jobs/{id}/`
- **说明**：获取单个同步任务的详细信息。

##### 路径参数

| 参数名 | 类型 | 说明 |
| ------ | ---- | ---- |
| `id`   | int  | 任务主键 `id` |

##### 响应

字段同 10.3.2 响应。

---

#### 10.3.5 同步任务 IP 明细

- **URL**：`GET /api/admin/bgm-sync/jobs/{id}/items/`
- **说明**：获取指定同步任务中每个 IP 的处理详情（分页）。

##### 路径参数

| 参数名 | 类型 | 说明 |
| ------ | ---- | ---- |
| `id`   | int  | 任务主键 `id` |

##### 查询参数（全部可选）

| 参数名 | 类型 | 说明 |
| ------ | ---- | ---- |
| `status` | string | 按状态过滤：`success` / `no_change` / `skipped_unbound` / `error` |
| `ip_name_snapshot` | string | 按 IP 名称模糊搜索 |

##### 响应示例（分页）

```json
{
  "count": 10,
  "page": 1,
  "page_size": 20,
  "next": null,
  "previous": null,
  "results": [
    {
      "id": 1,
      "ip": 42,
      "ip_name_snapshot": "原神",
      "bgm_subject_id": 12345,
      "status": "success",
      "created_count": 2,
      "linked_count": 1,
      "subject_type_updated": true,
      "error_message": null,
      "duration_ms": 500,
      "created_at": "2025-06-28T12:00:00Z"
    }
  ]
}
```

**字段说明**：

| 字段名 | 类型 | 说明 |
| ------ | ---- | ---- |
| `ip` | integer | IP 作品 ID |
| `ip_name_snapshot` | string | 同步时的 IP 名称快照 |
| `bgm_subject_id` | integer | 绑定的 BGM 作品 ID |
| `status` | string | `"success"` / `"no_change"` / `"skipped_unbound"` / `"error"` |
| `created_count` | integer | 新建角色数 |
| `linked_count` | integer | 回填 BGM ID 数 |
| `subject_type_updated` | boolean | 是否更新了作品类型 |
| `error_message` | string | 错误信息 |
| `duration_ms` | integer | 处理耗时（毫秒） |

---

## 十一、API 文档 / Schema 接口

项目集成 `drf-spectacular`，生成 OpenAPI 3.0 规范的 Schema 文件，并提供了 Swagger UI 和 ReDoc 两种交互式文档页面。无需登录即可访问。

| 方法 | URL                         | 说明                                            |
| ---- | --------------------------- | ----------------------------------------------- |
| GET  | `/api/schema/`              | OpenAPI 3.0 Schema（YAML 格式），供代码生成工具使用 |
| GET  | `/api/schema/swagger-ui/`   | Swagger UI 交互式文档页面，可直接在线测试 API     |
| GET  | `/api/schema/redoc/`        | ReDoc 文档页面，适合查看和分享                    |

> 开发环境可通过 Swagger UI 页面直接调试所有接口（需先通过登录接口获取 Token，在页面右上角 Authorize 按钮中填入 `Bearer <token>`）。

---

## 十二、OCR 订单截图识别

OCR 接口用于识别购物订单截图，自动提取商品名称、价格、数量、入手日期、店铺信息，并匹配合适的 IP、角色、品类等元数据。

> **鉴权说明**：本章节所有接口均需要登录，并在请求头携带 `Authorization: Bearer <access_token>`。  
> 任意登录用户（User / Admin）均可调用。该接口有独立的速率限制（按用户限流）。

### 12.1 识别订单截图

- **URL**：`POST /api/ocr/recognize/`
- **说明**：
  - 上传订单截图图片，后端通过 PaddleOCR 识别文字并进行结构化解析。
  - 自动拆分为多个商品条目（如果截图包含多件商品）。
  - 识别结果会匹配本地数据库中的 IP、角色和品类信息。
  - 识别结果会缓存 5 分钟（相同图片的重复请求直接返回缓存）。
  - `mode=preorder` 时按**预购定金单**解析：整图解析为单个预购（不拆分多商品、不做元数据匹配），返回定金 / 尾款 / 预计补款时间等字段，供「预购与尾款提醒」快速录入。

#### 请求体（multipart/form-data）

| 字段名 | 类型 | 必填 | 说明 |
| ------ | ---- | ---- | ---- |
| `image` | file | 是 | 订单截图，最大 10MB |
| `mode` | string | 否 | `goods`（默认，谷子录入）或 `preorder`（预购定金单） |
| `confidence_threshold` | float | 否 | 元数据匹配置信度阈值，低于此值的结果将被过滤，默认 `0.0`（仅 goods 模式生效） |

#### 响应示例（goods 模式，默认）

```json
{
  "name": "原神 荧 吧唧",
  "price": "12.50",
  "quantity": 1,
  "purchase_date": "2025-06-01",
  "is_official": true,
  "shop_name": "官方旗舰店",
  "raw_text": "所有回归的\nOCR文字行\n...",
  "suggestions": {
    "ip": { "id": 1, "name": "原神", "confidence": 0.85 },
    "characters": [
      { "id": 42, "name": "荧", "confidence": 0.88 }
    ],
    "category": { "id": 5, "name": "徽章/吧唧", "confidence": 0.76 }
  },
  "items": [
    {
      "name": "原神 荧 吧唧",
      "price": "12.50",
      "quantity": 1,
      "purchase_date": "2025-06-01",
      "is_official": true,
      "shop_name": "官方旗舰店",
      "raw_text": "商品标题行...\n¥12.50\n×1\n...",
      "source_lines": ["商品标题行...", "¥12.50", "×1"],
      "warnings": [],
      "suggestions": {
        "ip": { "id": 1, "name": "原神", "confidence": 0.85 },
        "characters": [ { "id": 42, "name": "荧", "confidence": 0.88 } ],
        "category": { "id": 5, "name": "徽章/吧唧", "confidence": 0.76 }
      }
    }
  ]
}
```

#### 响应示例（preorder 模式）

```json
{
  "preorder": {
    "name": "流萤粘土人手办",
    "platform": "淘宝",
    "shop_name": "miHoYo旗舰店",
    "order_no": "5127621876609013146",
    "deposit_amount": "60",
    "balance_amount": "309",
    "estimated_month": "2027-04",
    "time_granularity": "month",
    "raw_text": "所有回归的\nOCR文字行\n...",
    "warnings": []
  }
}
```

**preorder 字段说明**：

| 字段名 | 类型 | 说明 |
| ------ | ---- | ---- |
| `name` | string \| null | 手办名称（去括号组与尾部品牌词后） |
| `platform` | string \| null | 平台推断：`淘宝` / `哔哩哔哩会员购`，无法推断为 null |
| `shop_name` | string \| null | 店铺名称 |
| `order_no` | string \| null | 订单号（≥14 位数字串） |
| `deposit_amount` | string \| null | 定金金额（优先"实付价/实付款"，定金单实付即定金） |
| `balance_amount` | string \| null | 尾款金额（未识别为 null） |
| `estimated_month` | string \| null | 预计补款时间 `YYYY-MM`（出货月即补款月；季度粒度存季度首月） |
| `time_granularity` | string | `month`（默认）/ `quarter`（识别到季度文案时） |
| `raw_text` | string | 识别的完整原始文本 |
| `warnings` | array[string] | 识别警告（如尾款/出货时间未识别、多商品截图仅取第一条） |

> 预购定金单判定：全文命中 `定金 / 订金 / 尾款 / 补款 / 预售 / 预定` 任一关键词；非定金单截图在 preorder 模式下返回 400。`全款` 不计入判定（全款预付不是定金+尾款模式，同样返回 400）。

#### 错误响应

| 状态码 | 说明 |
| ------ | ---- |
| 400 | 缺少 `image` 字段 |
| 400 | 图片大小超过 10MB |
| 400 | 无法解码图片格式 |
| 400 | 图片中未识别到文字 |
| 400 | 无法从截图中解析出商品条目 |
| 400 | preorder 模式下截图非定金单 |
| 500 | OCR 内部处理失败 |

#### 识别说明

1. **图片预处理**：对于高个子手机截图（宽高比 ≥ 1.6，高度 ≥ 1600px），自动裁剪顶部 10% 和底部 1% 的 UI 元素（状态栏、导航栏）；缩放最长边至 1280px。
2. **OCR 引擎**：使用 PaddleOCR（PP-OCRv4，中文模型）。
3. **商品拆分**：通过空间分析（边界框坐标）将多个商品拆分为独立条目，支持汇总行检测（如"共 N 件"）。
4. **字段提取**：通过正则提取价格（`¥12.50`）、数量（`×1`）、日期、店铺名称和官方/同人状态。
5. **元数据匹配**：多策略匹配（子串 → jieba 分词模糊 → 全文模糊兜底）将文本与数据库中的 IP、角色、品类匹配，最多返回 3 个角色建议。
6. **预购解析（preorder 模式）**：以"店铺行之下、汇总行之上"为商品窗口，名称优先取与首个价格同行的非噪音行；定金优先取"实付价/实付款"行；尾款匹配 `尾款N元`；预计补款时间按优先级匹配：① 季度文案（`预计2027年Q2出货`、`预计2027年第四季度` 等，返回 quarter 粒度、存季度首月）→ ② 带年月份（`预计2027年4月出货`，需 `预计` 前缀，出货词可选）→ ③ 出货/补款/尾款字样 + `时间` 后的带年日期（`出货时间：2027年4月`、`尾款时间：2027-04-15`，需带年份，"间"字可省略；纯日期文案如 `尾款：2027年4月15日` 不作为预计补款月）→ ④ 仅月份（`预计12月到货`，按识别当天推断年份）；多个不同实付价时警告并仅按第一条登记。

---

## 十三、预购与尾款提醒模块（`apps.reminder`）

### 9.1 概述

用户在其他平台（淘宝 / 天猫 / 京东 / 代购等）下单手办并支付定金后，可在本平台登记预购信息。系统按**预计补款时间**自动生成站内通知，支持两种粒度：

- **按月**（`time_granularity=month`，默认）：预计某月补款，`estimated_month` 存当月 1 日，提前 **30 天**进入提醒窗口；
- **按季度**（`time_granularity=quarter`）：预计某季度内补款，`estimated_month` 存**季度首月** 1 日（如 Q3 存 7 月 1 日），提前 **45 天**进入提醒窗口，季度首月即视为进入补款期。

- **即将补款**（`preorder_soon`）：进入预计补款月份首日往前 30 天的窗口后生成一次；
- **已到补款期**（`preorder_due`）：到达预计补款月份首日（含逾期）后生成一次；
- **已取消补款**（`preorder_cancelled`）：取消预购时生成，同时旧提醒标记为已过期（`is_stale`）；
- **已转正**（`preorder_converted`）：补款后转正为谷子时生成；
- **已延期**（`preorder_delayed`）：跳票延期时生成，正文写明原时间→新时间；再次延期时上一条自动置为已过期。

同一预购同一类型**只生成一条活跃通知**（数据库唯一约束 `(user, preorder, type, is_stale)` 兜底），重复轮询不会刷屏。

### 9.2 数据模型

#### `Preorder` 预购登记表

| 字段名 | 类型 | 说明 |
| ------ | ---- | ---- |
| `id` | UUID (PK) | 预购 ID |
| `user` | FK -> `User` | 所属用户 |
| `name` | Char(200), 索引 | 手办名称（必填） |
| `platform` | Char(50) | 下单平台（可空） |
| `shop_name` | Char(100) | 店铺名称（可空） |
| `order_no` | Char(100) | 订单号（可空） |
| `deposit_amount` | Decimal(10,2) | 定金金额（必填，≥0） |
| `balance_amount` | Decimal(10,2), 可空 | 尾款金额（未知可空，≥0） |
| `estimated_month` | Date, 索引 | 预计补款时间（粒度起点）：月粒度存当月 1 日，季度粒度存**季度首月** 1 日 |
| `time_granularity` | Char(10) | 时间粒度：`month` 按月（默认）/ `quarter` 按季度 |
| `delay_count` | PositiveInt | 跳票延期累计次数（只读，由 delay action 递增） |
| `status` | Char(20) | `pending` 待补款 / `paid` 已补款 / `cancelled` 已取消 / `converted` 已转正 |
| `paid_at` | DateTime, 可空 | 补款时间（mark-paid 时写入） |
| `goods` | OneToOne -> `Goods`, 可空 | 转正后的谷子 |
| `notes` | Text, 可空 | 备注 |
| `created_at` / `updated_at` | DateTime | 时间戳 |

**状态机（单向）**：`pending → paid`（mark-paid，不可逆）；`pending → cancelled`（取消）；`paid → converted`（转正，终态）。已补款后不能再取消；已取消 / 已补款后不能再转正。

#### `PreorderDelayRecord` 预购延期记录表

| 字段名 | 类型 | 说明 |
| ------ | ---- | ---- |
| `id` | BigInt (PK) | 记录 ID |
| `preorder` | FK -> `Preorder`, 索引 | 关联预购（删除预购级联删除） |
| `from_month` | Date | 原预计补款时间（粒度起点） |
| `to_month` | Date | 延期后补款时间（粒度起点） |
| `from_granularity` / `to_granularity` | Char(10) | 原 / 延期后时间粒度（延期不改粒度，两者相同） |
| `reason` | Char(100) | 延期原因（默认「厂家跳票」） |
| `note` | Text | 补充说明（选填） |
| `created_at` | DateTime | 操作时间 |

#### `Notification` 通知表

| 字段名 | 类型 | 说明 |
| ------ | ---- | ---- |
| `id` | BigInt (PK) | 通知 ID |
| `user` | FK -> `User`, 索引 | 接收用户 |
| `type` | Char(30) | `preorder_soon` / `preorder_due` / `preorder_cancelled` / `preorder_converted` / `preorder_delayed` |
| `title` / `message` | Char(100) / Text | 标题与正文 |
| `preorder` | FK -> `Preorder`, 可空 | 关联预购（删除预购级联删除通知） |
| `is_read` | Boolean, 索引 | 是否已读 |
| `is_stale` | Boolean, 索引 | 是否已过期（取消 / 延期后置 True，界面置灰） |
| `created_at` | DateTime, 索引 | 创建时间 |

### 9.3 预购接口（`/api/preorders/`）

权限：登录用户仅可操作自己的数据（管理员可见全部）。列表分页格式：`{count, page, page_size, next, previous, results}`。

> **快速录入**：新增预购支持智能录入（见第十二章 OCR 接口）——上传订单截图（`mode=preorder`），自动解析手办名称、平台、店铺、订单号、定金、尾款、预计补款时间并预填表单，解析不了的字段留空由用户补充。编辑预购不提供 OCR。

| 方法 / 路径 | 说明 |
| ---------- | ---- |
| `GET /api/preorders/` | 列表；`?status=` 过滤、`?search=` 名称模糊搜索；默认按 `estimated_month` 升序 |
| `POST /api/preorders/` | 创建；`estimated_month` 归一化为粒度起点（月粒度=当月 1 日，季度粒度=**季度首月** 1 日，传季度内任意日期均可）；创建后若已进入提醒窗口立即生成通知 |
| `GET /api/preorders/{id}/` | 详情（含 `goods_id` / `goods_name`） |
| `PATCH /api/preorders/{id}/` | 部分更新；`status` 只读（状态流转走专用 action）；`estimated_month` / `time_granularity` 创建后不可修改，改期必须走 `delay` action |
| `DELETE /api/preorders/{id}/` | 删除（级联删除关联通知） |
| `POST /api/preorders/{id}/mark-paid/` | 仅 `pending`；写 `paid_at`，关联提醒自动已读；不可逆 |
| `POST /api/preorders/{id}/cancel/` | 仅 `pending`；旧提醒置为已过期，生成「已取消补款」通知 |
| `POST /api/preorders/{id}/delay/` | 仅 `pending`；跳票延期：顺延预计补款时间（必须晚于当前，粒度不变），写延期记录、`delay_count` 递增、旧提醒置过期并按新时间重新生成，生成「已延期」通知（见 9.3.1） |
| `GET /api/preorders/{id}/delays/` | 延期历史（新→旧，不分页）；越权 404 |
| `POST /api/preorders/{id}/convert-to-goods/` | 仅 `paid` 且未转正（重复转正 409）；转正为谷子（见 9.4） |
| `GET /api/preorders/stats/` | 统计概览（纯读，零副作用）；权限语义与列表一致：普通用户统计自己的预购，管理员统计全部 |

`GET /api/preorders/stats/` 响应示例：

```json
{
  "pending_count": 8,
  "due_this_month": 2,
  "due_this_quarter": 1,
  "converted_count": 3,
  "total_pending_balance": "2450.50"
}
```

- `pending_count`：待补款数量；
- `due_this_month`：本月到期（**月粒度**且 `estimated_month` 为当月）；
- `due_this_quarter`：本季到期（**季度粒度**且 `estimated_month` 为当季首月）；
- `converted_count`：已转正数量；
- `total_pending_balance`：待补款预购的尾款总额（字符串，两位小数；尾款未知的条目按 0 计）。

### 9.3.1 跳票延期（`POST /api/preorders/{id}/delay/`）

手办厂商产能不足跳票时，可将预计补款时间**顺延**到更晚的月份/季度，每次延期留下历史记录：

**请求体**：

```json
{
  "to_month": "2026-12-01",
  "reason": "厂家跳票",
  "note": "官方公告延期到 12 月"
}
```

- `to_month` 必填：延期后的目标时间，按预购当前粒度归一化（月粒度=当月 1 日，季度粒度=季度首月 1 日，传季度内任意日期均可）；**必须严格晚于当前预计补款时间**，相等或更早返回 400；
- `reason` 选填（默认 `厂家跳票`，≤100 字）；`note` 选填（补充说明）；
- 仅 `pending` 可延期（含已过补款期仍未补款的），其余状态 400；时间粒度创建后不可修改。

**动作副作用（整体事务）**：事务内先通过行锁重新读取预购，状态和目标时间校验均以锁定后的最新值为准，并发延期按获得锁的顺序串行处理。

1. 写一条 `PreorderDelayRecord`（原时间→新时间、原因、备注）；
2. `estimated_month` 更新为新时间，`delay_count` +1；
3. 旧 `preorder_soon` / `preorder_due` 提醒置 `is_stale=True, is_read=True`，按新时间重新生成（新时间若已进提醒窗口立即生成，否则由惰性轮询生成）；
4. 生成一条 `preorder_delayed`「已延期」通知（标题《XX》已延期，正文含原→新时间）；再次延期时上一条活跃的「已延期」通知自动置为已过期。

成功返回 200 + 预购详情（含 `delay_count`）。

### 9.4 转正为谷子

补款完成后可将预购**转正**为平台内谷子对象，使用独立序列化器 `ConvertPreorderToGoodsSerializer`（不复用谷子创建接口的查重 / 合并逻辑）：

**请求体**（`ip` / `category` / `characters` 均为 ID）：

```json
{
  "name": "流萤 1/7 手办",
  "ip": 1,
  "category": 3,
  "characters": [5, 6],
  "theme": 2,
  "status": "draft",
  "notes": "补款完成"
}
```

- `ip`、`category` 必填；`status` 默认 `draft`（草稿），非草稿时 `characters` 至少一个；
- **金额 / 日期自动迁移**：`price = 定金 + 尾款`（尾款未知则仅定金）；`purchase_date = 补款日`；未显式传 `notes` 时沿用预购备注；
- 成功返回 201 + 预购详情（`goods_id` / `goods_name` 已回填），并生成「已转正」通知；校验失败 400 且无任何写入。

### 9.5 通知接口（`/api/notifications/`）

| 方法 / 路径 | 说明 |
| ---------- | ---- |
| `GET /api/notifications/` | 当前用户通知分页列表（新→旧，page_size 20）；`?unread_only=1` 仅未读；**纯读、零副作用** |
| `GET /api/notifications/unread-count/` | `{unread_count}`；**唯一触发惰性同步的读接口**（前端 60s 轮询驱动，同步频率有界） |
| `POST /api/notifications/read/` | `{ids: [1,2]}` 批量已读（越权 id 忽略） |
| `POST /api/notifications/read-all/` | 全部已读 |

### 9.6 惰性同步机制

通知生成采用**惰性同步**（无需 cron / 调度器）：

1. `unread-count` 轮询或预购写操作（创建 / 更新 / 标记补款 / 取消 / 转正 / 跳票延期）时，扫描该用户 `pending` 预购；
2. 按窗口规则 `get_or_create(user, preorder, type, is_stale=False)` 幂等生成；
   3. 取消 / 延期时，旧 `preorder_soon` / `preorder_due` 置为 `is_stale=True, is_read=True`；延期后按新时间重新生成。

### 9.7 社团公开目录与推荐

公开社团目录使用 `GET /api/clubs/`。默认按社团名称升序返回，工具型调用（例如从社团导入谷子）不传推荐参数即可保持稳定顺序。

| 参数 | 说明 |
| ---- | ---- |
| `search` | 按社团名称或简介搜索；搜索结果固定按名称排序，不支持推荐排序 |
| `ordering=name` | 显式按社团名称升序排序 |
| `ordering=recommended` | 启用混合推荐排序，必须同时提供 `recommendation_seed` |
| `recommendation_seed` | 1-64 位字母、数字、下划线或连字符；推荐模式下同一用户和种子得到稳定完整顺序，适合分页；更换种子可探索另一轮顺序 |

推荐排序只改变公开目录顺序，不改变社团候选资格或社团内部谷子顺序。登录吃谷人的画像使用非草稿个人库存、社团收藏和已导入的社团目录条目；匿名用户或没有有效画像时使用有效收藏/导入热度、最近上架时间和上架数量进行冷启动。草稿、下架条目和无效账号不会参与推荐统计。推荐不采集浏览、点击或曝光事件。

`ordering=recommended` 与非空 `search` 同时传入，或缺少 / 超出格式限制的 `recommendation_seed`，返回 `400`。

### 9.8 社团工作台接口

社团目录管理接口使用 `/api/clubs/me/goods/`。目录条目仍使用 `draft`、`listed`、`unlisted` 三态，并额外返回 `publish_at`、`publish_failed_at`、`publish_error`。`publish_at` 只接受草稿的未来时间，前端按北京时间输入，后端统一以 UTC 存储。

| 方法 / 路径 | 说明 |
| ---------- | ---- |
| `GET /api/clubs/me/goods/?status=&search=&sort=` | 社团目录分页列表，响应含 `summary`（总数、三态数量）；`sort` 支持 `order`、`name`、`created` |
| `POST /api/clubs/me/goods/reorder/` | `{goods_ids: [uuid...]}`，事务内更新公开顺序 |
| `GET /api/clubs/me/popularity/?status=&search=&sort=` | 返回 `{items, summary}`；按去重吃谷人统计意向入手 / 已入手人数，`sort` 支持 `order`、`name`、`intended`、`acquired` |

定时上架由 APScheduler 每分钟检查一次。到期草稿在行锁事务内原子切换为 `listed`；缺少角色或执行异常时保留 `draft`，写入 `publish_failed_at` / `publish_error` 并清除 `publish_at`，不会自动重试。手动上架、下架和取消计划会清除 `publish_at` 及旧失败元数据。

### 9.9 游戏化成就与奖励

游戏化接口要求吃谷人身份，并由 `GAMIFICATION_ENABLED` 与已初始化的 `GamificationConfig.rollout_at` 共同控制。

| 方法 / 路径 | 说明 |
| --- | --- |
| `GET /api/gamification/summary/` | 当前指标、未读解锁数、已装备奖励和公开徽章 ID |
| `GET /api/gamification/overview/` | 成就状态、两级规则条件进度、完成度和奖励 |
| `GET /api/gamification/rewards/` | 奖励目录；包含已拥有奖励，并标记 `owned` |
| `POST /api/gamification/achievements/{id}/claim/` | 领取已解锁成就的全部奖励，重复调用幂等 |
| `PUT /api/gamification/equipment/` | `{slot, reward_id}` 装备或取消装备；奖励必须已拥有且启用 |
| `PUT /api/gamification/public-badges/` | `{reward_ids}` 设置最多 3 枚公开徽章 |
| `POST /api/gamification/seen/` | 清除未读解锁提示 |

指标只记录功能初始化后的新增事件。存量数据会冻结为来源基线；谷子减量和删除不回退。合格谷子状态为 `in_cabinet`、`outdoor`、`sold`，`draft` 和 `intended` 不计入。消费由谷子的 `quantity × price` 和已补款预购金额组成，预购转正不会重复计算。有效角色痛柜要求展柜设置主角色，且至少 3 件合格谷子关联该角色。

社团商品在草稿状态导入时，限时成就以商品状态首次进入 `in_cabinet`、`outdoor` 或 `sold` 的时间作为生效时间；时间窗结束后再变为有效不会追溯解锁。

筛选中同一维度的多个 ID 按 OR 匹配，不同维度必须在同一件谷子记录上同时满足。多角色谷子的件数和金额按整件计入，不做角色分摊。未关联谷子的预购事件没有 IP、角色、品类维度，因此不会命中带这些筛选条件的消费成就。角色、IP、品类和官谷属性后续修正会影响去重数量；历史件数/消费事件仍按事件发生时快照判断，不会把既有金额回溯归入新维度。

一个展柜对应一个角色痛柜生命周期；达到有效条件后切换主角色不会把同一展柜重复计为新的角色痛柜。移除谷子或删除展柜不会回退已经累计的成就进度。

为避免消费账本在删除/解绑后重复计数，已补款或已转正的预购不允许删除；如需撤销，应先通过专门的数据修复流程处理历史成就事件。

奖励停用只影响库存中尚未拥有该奖励的用户和新的目录展示。已拥有但停用的奖励仍会保留在用户奖励库中，可以继续领取、装备和公开展示。

初始化流程：

```bash
python manage.py seed_gamification
python manage.py initialize_gamification --at 2026-09-19T00:00:00+08:00
```

初始化只能成功执行一次；异常或故障恢复使用 `reconcile_gamification`。同步失败会写入 `MetricSyncFailure`，由 reconcile 重试并统一重算受影响用户。



