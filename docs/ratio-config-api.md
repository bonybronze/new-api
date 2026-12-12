# 公开价格与倍率接口

## 开启与请求

在「系统设置 → 计费设置 → 模型价格」开启「暴露倍率接口」，并点击「保存模型价格」。

```bash
curl --fail-with-body 'https://你的域名/api/ratio_config' \
  -H 'Accept: application/json'
```

接口为 `GET`，不需要 API Key 或登录。关闭开关时返回 HTTP `403`，开启后返回 HTTP `200`。接口受请求频率限制。

## 返回示例

以下仅用于说明结构，模型名及单价以后台实际配置为准；HappyWan 示例价格不是官方报价。未配置 HappyWan 时 `happywan_pricing` 为 `{}`。

```json
{
  "success": true,
  "message": "",
  "data": {
    "model_ratio": {},
    "completion_ratio": {},
    "cache_ratio": {},
    "create_cache_ratio": {},
    "model_price": {},
    "happywan_pricing": {
      "happywan": {
        "resolutions": {
          "480P": { "input_price": 0.1, "output_price": 0.1 },
          "720P": { "input_price": 0.2, "output_price": 0.2 },
          "1080P": { "input_price": 0.3, "output_price": 0.3 }
        }
      },
      "happywan-prime": {
        "resolutions": {
          "480P": { "input_price": 0.1, "output_price": 0.2 },
          "720P": { "input_price": 0.2, "output_price": 0.4 },
          "1080P": { "input_price": 0.3, "output_price": 0.6 }
        }
      }
    },
    "seedaudio_pricing": {
      "pre_consume_seconds": 60,
      "models": {
        "doubao-seed-audio-1-5-261128": {
          "audio_generation": 1,
          "audio_separation": 0.35,
          "video_reference": 6,
          "video_dubbing": 4
        }
      }
    }
  }
}
```

## 价格单位与使用方式

| 字段 | 含义 |
| --- | --- |
| `model_ratio` | 模型基础倍率，非人民币单价 |
| `completion_ratio` | 输出 token 相对倍率 |
| `cache_ratio` / `create_cache_ratio` | 缓存读取 / 创建倍率 |
| `model_price` | 通用按次价格，单位美元/次 |
| `happywan_pricing` | 按模型和分辨率配置的 HappyWan 阿里协议价格，单位人民币/秒 |
| `input_price` | 所有输入参考视频总时长的每秒价格 |
| `output_price` | 实际生成视频时长的每秒价格 |
| `seedaudio_pricing.models` | SeedAudio 各任务类型的价格，单位人民币/分钟 |
| `pre_consume_seconds` | SeedAudio 创建任务时预扣的秒数 |

HappyWan 与 HappyWan Prime 分别返回后台配置；HappyWan 的输入、输出单价相同，Prime 可以不同。

HappyWan 最终费用（人民币）为：

```text
(input_video_duration × input_price + output_video_duration × output_price) × 调用分组倍率
```

未带参考视频时 `input_video_duration` 为 `0`。旧 Doubao 协议的 HappyWan token 计价仍使用原有通用倍率配置，与此按秒配置分开。

SeedAudio 最终费用（人民币）为：

```text
usage.duration_ms / 60000 × 对应任务分钟单价 × 调用分组倍率
```

上述公开接口返回后台基础配置，没有乘调用分组倍率，不返回用户专属折扣或分组倍率。

价格配置更新后会使此接口缓存失效，下次读取返回新配置。此接口只读，不用于修改价格或创建生成任务。

使用 `jq` 仅提取 HappyWan 和 SeedAudio 配置：

```bash
curl --fail-with-body -sS 'https://你的域名/api/ratio_config' \
  | jq '.data | {happywan_pricing, seedaudio_pricing}'
```
