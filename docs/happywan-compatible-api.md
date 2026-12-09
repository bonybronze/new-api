<!-- Source: https://www.yuque.com/huicundeyouhuo-dtb95/tci6ux/op6gpsukpf6ogy4a?singleDoc# -->
<!-- Retrieved 2026-12-09; source document updated 2026-12-07T14:55:35.000Z. -->

# 筷子科技 AI 开放平台：happywan（万相视频新生成模型）视频生成兼容接口文档

>

**版本**: v1.1
**更新日期**: 2026-12-07
**适用范围**: 已开通 OpenAPI 且已开通 happywan 产品权限的客户

本接口对阿里云百炼 happywan（万相视频新生成模型）官方接口做**协议级兼容**：接口 path 后缀、请求体、响应体、错误码格式均与官方一致。迁移只需改 Base URL、换鉴权，业务代码无需修改。

---

## 迁移说明（从官方切换到筷子代理）

当前直连阿里云百炼的客户，只改两处：

1. **Base URL**：`https://{WorkspaceId}.cn-beijing.maas.aliyuncs.com` → `https://<我方域名>/ai-open-platform-api/happywan`
2. **鉴权**：`Authorization: Bearer <DASHSCOPE_API_KEY>` → `Authorization: Bearer <筷子 ApiKey>`

`model` 沿用 `happywan / happywan-prime` 不变。其余全部保持不变：

- path 后缀逐字一致：创建 `POST /api/v1/services/aigc/video-generation/video-synthesis`，查询 `GET /api/v1/tasks/{task_id}`
- 请求体 `input` / `parameters` 字段与官方一致（`seed` / `prompt_extend` 本模型不支持，见「差异」第 4 条）
- 响应体外层结构 `output` / `usage` / `request_id` 与官方一致
- 错误体 `{code, message, request_id}` 与官方一致

### 迁移前后对照

>

我方 Base URL 不含上游 workspace / 地域标识，上游账号调整由我方后台切换，客户侧零感知。

---

## 概述

happywan 是全模态参考视频生成模型，单次最长输出 45 秒，支持：

| 能力 | 触发方式 |
| --- | --- |
| 文生视频 | 仅传 `input.prompt`，不传 `input.media` |
| 首帧 / 尾帧 / 首尾帧生视频 | `media[].type` = `first_frame` / `last_frame` |
| 全模态参考生视频 | `media[].type` = `reference_image` / `reference_video` / `reference_audio` 任意组合 |
| 视频编辑 | `reference_video` + 提示词含编辑意图，`reference_task_type=edit` |
| 视频延长 | `reference_video` + 提示词含延长意图，`reference_task_type=extend` |

视频生成为**异步任务**：先创建任务拿 `output.task_id`，再轮询查询接口。成功后视频地址有两个字段：

- `output.video_url`：上游原始直链（官方协议字段），约 24 小时有效

建议轮询间隔 **15 秒以上**。

---

## 鉴权方式

| 方式 | Header | 说明 |
| --- | --- | --- |
| Bearer Token（推荐） | `Authorization: Bearer <筷子 ApiKey>` | 与官方头形态一致，迁移只换 token |
| ApiKey 头（兼容回退） | `ApiKey: <筷子 ApiKey>` | 未带 `Authorization` 时生效 |

- scheme 大小写不敏感（`Bearer` / `bearer` 均可）。
- 若 ApiKey 开启了来源 IP 白名单，请求源 IP 需在白名单内，否则返回 `401 InvalidApiKey`。

---

## 公共说明

- **Base URL**：`https://<我方域名>/ai-open-platform-api/happywan`
- **Content-Type**：`application/json`
- **请求体大小上限**：**50 MB**（与官方 HTTP body 上限对齐；超限返回 `400 InvalidParameter`）

### 示例索引

本文档所有示例均为可直接执行的 `curl`，替换 `<我方域名>` 与 `<筷子 ApiKey>` 两个占位符即可运行。

](#1-创建视频生成任务)](#异常示例)](#2-查询任务)| 场景 | 位置 |
| --- | --- |
| 文生视频 / 图生视频 / 参考生视频 / 视频编辑 / 视频延长 | [创建接口 curl 样例 |
| 异常：`model` 取值错误、base64 用于 `reference_video`（均预期 400） | [异常示例 |
| 查询任务 | [查询任务 curl 样例 |

### 响应结构

创建成功（HTTP 200）：

查询成功（HTTP 200）：见「查询任务」。

错误响应（HTTP 非 2xx）：

>

**查询失败任务同样返回 HTTP 200**，`task_status=FAILED`，原因在 `output.code` / `output.message`。

---

## 1. 创建视频生成任务

**请求路径**：`POST {BASE_URL}/api/v1/services/aigc/video-generation/video-synthesis`

### 请求头

| Header | 必填 | 说明 |
| --- | --- | --- |
| `Authorization` | 是 | `Bearer <筷子 ApiKey>` |
| `Content-Type` | 是 | `application/json` |

### 请求体

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `model` | string | 是 | 模型名，取 `happywan` |
| `input` | object | 是 | `prompt` 与 `media` 至少一项非空 |
| `input.prompt` | string | 条件必填 | 提示词，最长 20000 字符；可用「图1」「视频1」「音频1」按 media 数组顺序指代素材 |
| `input.media` | array | 条件必填 | 媒体素材数组，元素为 `{type, url}` |
| `parameters` | object | 否 | 生成参数，未传字段不下发，由上游取默认值 |

#### input.media[].type

| type | 数量上限 | 说明 |
| --- | --- | --- |
| `first_frame` | 1 | 首帧图，严格作为视频第一帧 |
| `last_frame` | 1 | 尾帧图，严格作为视频最后一帧 |
| `reference_image` | 50 | 参考图，单张 ≤ 30 MB |
| `reference_video` | 10 段，总计 ≤ 45s | 参考视频，单段 2–45s，单文件 ≤ 200 MB |
| `reference_audio` | 10 段，总计 ≤ 45s | 参考音频，单段 2–45s，单文件 ≤ 15 MB |

**素材组合规则**（上游校验，违反时任务异步失败）：

- `first_frame` / `last_frame` 与 `reference_*` 三类**互斥**，不可同时出现
- `reference_image` / `reference_video` / `reference_audio` 之间可自由组合
- 视频编辑 / 视频延长必须包含 `reference_video`，可与 `reference_image` / `reference_audio` 组合

#### input.media[].url

支持两种形态：

| 形态 | 支持范围 | 说明 |
| --- | --- | --- |
| 公网 URL | 全部类型 | `http://` / `https://`，需公开可下载，有效期覆盖任务处理时段 |
| base64 data URI | `first_frame` / `last_frame` / `reference_image` / `reference_audio` | 形如 `data:image/png;base64,...` / `data:audio/mp3;base64,...`，编码后 ≤ 40 MB |

>

官方文档中的 `oss://dashscope-instant/...` 临时 URL **不支持**。该形态依赖百炼业务空间内部的 OSS 授权，经我方转发后上游无法访问，请在提交前自行转成公网 `https://` 地址。

`reference_video` **只接受公网 URL**：以 `data:image/` / `data:audio/` 开头会同步返回 `400 InvalidParameter`；`data:video/...` 不会被同步拦截，但也不属于任何 media 类型的放行形态，能否生成由上游裁决（失败时 `task_status=FAILED`，不计费）。
base64 素材在创建期由平台转存到自有对象存储，落库与提交上游均为 HTTPS URL，客户无需额外处理。

#### 媒体素材规格

以下约束由上游校验，平台不做前置拦截；不满足时任务异步失败（`task_status=FAILED`，不计费）。

| 类型 | 格式 | 规格 |
| --- | --- | --- |
| 图片 | JPEG / JPG / PNG / BMP / WEBP / HEIC / HEIF / TIFF / GIF | 单边 [240, 8000] px，长宽比 ≤ 8:1，单文件 ≤ 30 MB（首/尾帧传入 GIF 时只取首帧） |
| 视频 | MP4（H.264/AVC、H.265/HEVC + AAC/MP3）、MOV（同上 + PCM） | 单段 [2, 45]s，总计 ≤ 45s；帧率 [24, 60] fps；单边 [240, 4096] px，长宽比 ≤ 8:1，单文件 ≤ 200 MB |
| 音频 | WAV / MP3 | 单段 [2, 45]s，总计 ≤ 45s，单文件 ≤ 15 MB |

#### parameters

| 字段 | 类型 | 默认 | 说明 |
| --- | --- | --- | --- |
| `reference_task_type` | string | `auto` | `auto` / `reference` / `edit` / `extend` |
| `resolution` | string | `1080P` | `1080P` / `720P` / `480P` |
| `ratio` | string | `adaptive` | `adaptive` / `21:9` / `16:9` / `4:3` / `1:1` / `3:4` / `9:16` |
| `duration` | integer | `-1` | `-1` = 智能时长；或 `[2, 45]` 整数秒 |
| `audio` | boolean | `true` | 输出是否带音轨（开关声音价格相同） |
| `return_last_frame` | boolean | `false` | true 时额外返回尾帧图 `output.last_frame_url`（JPEG，无水印） |
| `output_format` | string | `mp4` | `mp4` / `mov` |
| `watermark` | boolean | `false` | 是否加水印 |

`reference_task_type`** 与素材的强制对应**（上游校验，违反时任务异步失败）：

| 场景 | `media` 素材 | 允许的 `reference_task_type` |
| --- | --- | --- |
| 文生视频 | 不传 media | 必须 `auto` |
| 图生视频（首帧/尾帧/首尾帧） | 仅 `first_frame` / `last_frame` | 必须 `auto` |
| 全模态参考 | `reference_*` 组合 | `auto` 或 `reference` |
| 视频编辑 | 含 `reference_video` + 编辑意图提示词 | `auto` 或 `edit`（`edit` 时 `ratio` 必须 `adaptive`、`duration` 必须 `-1`） |
| 视频延长 | 含 `reference_video` + 延长意图提示词 | `auto` 或 `extend`（`extend` 时 `ratio` 必须 `adaptive`） |

>

邀测期除文生 / 图生视频外不建议用 `auto`：明确指定任务类型出结果更快。

### curl 样例

五个示例与官方文档一一对应，仅改两处：域名、ApiKey（`model` 取值与官方一致，无需改动）。请替换 `<我方域名>` 与 `<筷子 ApiKey>` 两个占位符。

>

参考生视频示例的 `prompt` 中，官方原文在中文引述里夹了未转义的英文双引号（`并说道："今天的阳光真好。"`），直接复制会导致 JSON 非法。本文档已去掉该处英文引号，语义不变。

**文生视频**（仅 `prompt`，不传 `media`）

**首帧 / 尾帧 / 首尾帧生视频**

传 `first_frame` 与 `last_frame` 严格指定首尾帧；也可以只传其中一个。

**参考生视频**

`reference_image` / `reference_video` / `reference_audio` 可自由组合，`prompt` 中按数组顺序用「图1」「视频1」「音频1」指代。

**视频编辑**

`reference_video` 传待编辑视频，`prompt` 写编辑指令；`edit` 时 `ratio` 必须 `adaptive`、`duration` 必须 `-1`。

**视频延长**

`prompt` 需含延长意图；`extend` 时 `ratio` 必须 `adaptive`。

### 异常示例

以下请求会被同步拦截（HTTP 400），可直接执行验证错误体格式。

`model`** 取值错误**：

预期响应：

**base64 用在 **`reference_video`** 上**（该类型只收公网 URL）：

预期响应：

>

平台识别的 base64 前缀仅 `data:image/` 与 `data:audio/`。`data:video/...` 不触发同步拦截，但也不属于任何 media 类型的合法形态，最终由上游裁决（失败时 `task_status=FAILED`，不计费）。

### 响应示例

创建成功（HTTP 200）：

请保存 `output.task_id` 用于查询。该 id 是**筷子任务 id**（形如 `kz-cgt-...`），非上游数值 id；语义与官方等同，但长期有效（不设 24 小时查询期限），详见「与官方接口的差异」第 1 条。

>

**创建非幂等**：超时或响应丢失后请勿直接重投，可能产生重复任务与重复计费。重试前请先与平台方核对原参数特征。

---

## 2. 查询任务

**请求路径**：`GET {BASE_URL}/api/v1/tasks/{task_id}`

### 请求头

| Header | 必填 | 说明 |
| --- | --- | --- |
| `Authorization` | 是 | `Bearer <筷子 ApiKey>` |

### 路径参数

| 参数 | 必填 | 说明 |
| --- | --- | --- |
| `task_id` | 是 | 创建接口返回的 `output.task_id` |

### curl 样例

### 响应示例

**排队 / 处理中**（HTTP 200）：

**任务成功**（HTTP 200）：

**任务失败**（HTTP 200，错误在 `output` 内）：

**上游状态未知**（HTTP 200，`task_status=UNKNOWN`）。该状态在轮询阶段由上游返回，表示上游侧任务不存在或状态未知（含上游 `task_id` 超 24 小时有效期）。**我方 **`task_id`** 长期可查**，若 `task_id` 本身不存在或不属于本账号，返回 HTTP 404 `NotFound`：

### output 字段

| 字段 | 出现时机 | 说明 |
| --- | --- | --- |
| `task_id` | 恒在 | 筷子任务 id |
| `task_status` | 恒在 | `PENDING` / `RUNNING` / `SUCCEEDED` / `FAILED`；上游返回 `CANCELED` / `UNKNOWN` 时原样透出 |
| `submit_time` / `scheduled_time` / `end_time` | 上游提供时 | 上游时间戳，原样透出（格式 `YYYY-MM-DD HH:mm:ss.SSS`，时区为上游服务端时区） |
| `orig_prompt` | 上游提供时 | 上游回显的提示词 |
| `video_url` | 成功时 | **上游原始直链**（官方协议字段），带签名参数，**临时有效（约 24 小时）**；过期后重新查询返回的仍是首次签发的那条链，不会自动刷新 |
| `last_frame_url` | `return_last_frame=true` 且成功时 | 尾帧图，**上游临时链，24 小时有效，不转存，需及时保存** |
| `output_format` | 上游提供时 | `mp4` / `mov` |
| `code` / `message` | 失败时 | 上游错误码与原因 |
| `vendor_task_id` | 上游 id 可用时 | 上游任务 id，仅用于排障，不参与任何调用 |

>

上例中 `last_frame_url` 仅在请求 `parameters.return_last_frame=true` 时出现。
`usage` 字段（上游原样透传，字段以上游实际返回为准）：

| 字段 | 说明 |
| --- | --- |
| `usage.video_count` | 生成视频数量，固定 `1` |
| `usage.duration` | 总时长（秒）。无参考视频时等于输出时长；有参考视频时等于输入 + 输出时长 |
| `usage.input_video_duration` | 输入参考视频总时长（秒），无输入时为 `0.0` |
| `usage.output_video_duration` | 输出视频时长（秒） |
| `usage.fps` | 生成视频帧率，默认 `24` |
| `usage.SR` | 实际生成分辨率档（如 `1080` / `720`），与 `usage.output_video_duration` 共同决定计费 |
| `usage.ratio` | 实际宽高比 |
| `usage.output_format` | 产物格式。上游示例出现在 `usage` 中，但字段表写在 `output` 下 |

>

官方文档的响应参数表把 `output_format` 列在 `output` 下，其示例却把它放在 `usage` 中，属文档自身不一致。我方 `usage` 为上游原样透传、`output.output_format` 单独取值，**两处是否出现取决于上游实际返回**；需要该字段时请做空值兜底，或直接使用请求时传入的 `parameters.output_format`（默认 `mp4`）。

**轮询建议**：间隔 ≥ 15 秒。终态（`SUCCEEDED` / `FAILED`）一旦进入不再变化。

`CANCELED` / `UNKNOWN` 由上游原样透出：二者在平台内部均按失败终态处理（不再轮询、不计费），客户端应按失败处理。`UNKNOWN` 表示上游侧该任务不存在或状态未知（含上游 `task_id` 超过 24 小时有效期）。我方 `task_id` 本身长期可查，不受此限制。

---

## 与官方接口的差异

1. `task_id`** 是筷子任务 id（**`kz-cgt-...`**），非上游 id。**
只能用于查询我方接口，不能用于调用上游接口。语义与官方一致（保存 → 轮询 → 取结果），业务逻辑无需修改。查询只读我方库，不触达上游。与官方的两处实质差异：

| 项 | 官方 | 我方 |
| --- | --- | --- |
| `task_id` 有效期 | 24 小时，超时查询返回 `UNKNOWN` | **长期有效**：查询只读我方库、不触达上游，历史任务随时可查 |
| `UNKNOWN` 何时出现 | 主要因超 24 小时 | 轮询期间上游返回 `UNKNOWN` 时原样透出（上游侧任务不存在或状态未知） |

1. 因此「必须在 24 小时内取走结果」这条官方约束在我方**不成立**；产物地址本身的时效性见「差异」第 2、3 条。
2. `last_frame_url`** 不转存。**
与官方一致为上游临时链（24 小时），需要长期保存请及时下载。
3. `seed`** / **`prompt_extend`** 不可用。**
本模型邀测版未提供这两个参数，传入后上游会拒绝（任务异步失败），请勿依赖。
4. `oss://`** 临时 URL 不支持。**
官方允许 `oss://dashscope-instant/...`（需先调百炼上传接口换临时 URL）。该协议依赖百炼业务空间的内部 OSS 授权，经我方转发后上游无法访问，请统一改用公网 `https://` 地址或 base64 data URI。
5. **前置校验比官方更严格（同步 400）。**
以下三类在创建时同步拒绝，官方可能要等到异步失败：

其余约束（媒体互斥、各类数量/时长上限、`ratio` / `duration` 取值与组合、内容审核）**不做前置拦截**，由上游异步裁决，失败任务返回 `task_status=FAILED` 且**不计费**。这样可避免「直连官方能过、走我方却被拦」的兼容缺口。

- `prompt` 与 `media` 都为空
- `reference_video` 的 `url` 以 `data:image/` 或 `data:audio/` 开头（该类型只收公网 URL；`data:video/` 不在放行矩阵内，不会被同步拦截，由上游裁决）
- `reference_task_type` 不在 `auto` / `reference` / `edit` / `extend` 枚举内
1. **账号级并发上限。**
每个账号的 happywan 进行中任务数达到上限时，创建请求返回 `429 Throttling`。任务进入终态后释放名额。上限由平台配置，需调整请联系平台方。
2. `output.vendor_task_id`** 为平台扩展字段。**
官方无此字段，仅便于排障。官方 SDK 解析时会忽略，不影响协议兼容。

---

## 计费说明

- **计费时长** = `usage.input_video_duration` + `usage.output_video_duration`（浮点秒，按上游实测值）
- **计费档位** = `usage.SR`（实际生成分辨率）；缺失时回退请求 `parameters.resolution`
- **金额** = ceil(计费时长 × 该档单价)，向上取整到「分」
- **失败任务不计费**

| 档位 | 参考单价 |
| --- | --- |
| 480P | 0.3 元/秒 |
| 720P | 0.6 元/秒 |
| 1080P | 1.2 元/秒 |

>

具体价目以平台商务报价 / 控制台计费页为准；成功任务异步扣费，创建前校验余额，余额不足返回 `429 InsufficientBalance`。

**场景差异**：

- **无参考视频**：`input_video_duration` 为 0，只按输出秒计费
- **视频延长 **`extend`：单向延长只对延长片段计费；双向延长的输出含原视频片段，计费包含输入视频时长
- **视频编辑 **`edit`：`duration` 必须为 `-1`，输出时长可能为非整数且略短于输入（误差约 0.2s），按实测秒数计费
- **智能时长 **`duration=-1`：按模型实际输出秒数计费

---

## 错误码表

**产品未授权（HTTP 403）**：账号未开通或已停用 happywan 产品权限时，创建接口返回 `403`，`code=OperationDenied.NoPermission`、`message=无该产品调用权限，请联系平台开通`。查询接口不受影响，已创建任务可正常查询。

同步错误（HTTP 状态码 + body 内 `code` / `message` / `request_id`）：

| HTTP | code | 触发场景 |
| --- | --- | --- |
| 400 | `InvalidParameter` | `model` 非 `happywan`、`prompt` 与 `media` 都为空、base64 用于 `reference_video`、`reference_task_type` 非法、请求体超 50 MB |
| 401 | `InvalidApiKey` | 未带鉴权头、key 无效或过期、来源 IP 不在白名单 |
| 403 | `OperationDenied.NoPermission` | 账号未开通或已停用产品权限（创建接口；见本节开头说明） |
| 404 | `NotFound` | 查询的 `task_id` 不存在、不属于本账号、或不属于 happywan 产品 |
| 429 | `Throttling` | 账号进行中任务数达上限，稍后重试 |
| 429 | `InsufficientBalance` | 账户余额不足，充值后再提交 |
| 500 | `InternalError` | 平台内部错误，请联系平台方排查 |

异步业务错误（任务处理失败）通过查询接口 **HTTP 200** 返回，位于 `output.code` / `output.message`：

| output.code（示例） | 含义 |
| --- | --- |
| `InvalidParameter` | 素材组合、数量、时长或分辨率等参数被上游判定非法 |
| `DataInspectionFailed` | 输入或输出未通过内容审核 |
| `InternalError` | 上游生成服务内部错误 |
| 其他上游码 | 由上游定义，`message` 内含可读原因 |

>

客户端建议：先看 HTTP 状态码，再看 body。同步阶段 4xx / 5xx 按错误处理；查询阶段无论 `task_status` 为何值都返回 HTTP 200，需读取 `task_status` 判定成败。

---

## 注意事项

1. **异步轮询**：建议间隔 ≥ 15 秒，避免触发限流。
2. **任务 ID**：`output.task_id` 是查询的唯一凭证，请妥善保存。该 id 长期有效，查询只读我方库。
3. **创建非幂等**：超时或响应丢失后请勿直接重投。
4. **媒体 URL**：必须是可公开访问的 HTTPS 地址（允许带签名参数），有效期需覆盖任务处理时段；请勿携带用户凭证与 URL fragment。
5. **视频地址保存**：`video_url` 为上游临时直链（约 24 小时，过期不刷新），`last_frame_url` 为 24 小时临时链。
6. **产品权限**：需平台侧开通 happywan 产品权限后方可调用（独立权限位，与 wan3 分开授权）。
7. **429 重试策略**：收到 `Throttling` 时建议指数退避（10s → 30s → 60s），不要高频硬重试；在途任务进入终态释放名额后即可恢复。

---

## 联系我们

如有接入问题或需要技术支持，请联系平台方获取帮助。
