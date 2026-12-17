import type { ConfusedTermPair } from '../types';

export const confusedPairs: ConfusedTermPair[] = [
  {
    "id": "cache-failure-modes",
    "title": "穿透 / 击穿 / 雪崩",
    "oneLineDiff": "不存在的数据、单热键失效、大面积失效，分别先定位触发条件。",
    "items": [
      {
        "term": "穿透",
        "meaning": "不存在的数据反复回源；校验、短期空值缓存和过滤器可协作。"
      },
      {
        "term": "击穿",
        "meaning": "热键失效造成集中回源；合并请求并限制回源并发。"
      },
      {
        "term": "雪崩",
        "meaning": "大量键或缓存服务失效；过期抖动配合限流、隔离和降级。"
      }
    ],
    "relatedKnowledgeIds": [
      "cache-penetration",
      "cache-breakdown",
      "cache-avalanche"
    ]
  },
  {
    "id": "performance-availability",
    "title": "高性能 / 高可用",
    "oneLineDiff": "性能衡量资源效率与延迟，可用性衡量约定服务是否持续可用。",
    "items": [
      {
        "term": "高性能",
        "meaning": "相同资源与负载下比较吞吐、尾延迟和错误率。"
      },
      {
        "term": "高可用",
        "meaning": "通过冗余、隔离与恢复减少故障影响，仍需可衡量目标。"
      }
    ],
    "relatedKnowledgeIds": [
      "high-performance",
      "high-availability"
    ]
  },
  {
    "id": "vertical-horizontal",
    "title": "垂直拆分 / 水平拆分",
    "oneLineDiff": "垂直按业务或字段拆，水平按记录拆。",
    "items": [
      {
        "term": "垂直拆分",
        "meaning": "不同业务表或字段集合分到不同存储边界，降低耦合。"
      },
      {
        "term": "水平拆分",
        "meaning": "相同结构的行按分片键分布，扩容量并增加跨片协作成本。"
      }
    ],
    "relatedKnowledgeIds": [
      "vertical-split",
      "horizontal-table",
      "horizontal-sharding"
    ]
  },
  {
    "id": "proxy-directions",
    "title": "正向代理 / 反向代理",
    "oneLineDiff": "正向代理代表客户端，反向代理代表服务端入口。",
    "items": [
      {
        "term": "正向代理",
        "meaning": "帮助客户端访问目标服务，常用于出口管理。"
      },
      {
        "term": "反向代理",
        "meaning": "接收外部请求并选择后端，常用于统一入口与转发。"
      }
    ],
    "relatedKnowledgeIds": [
      "forward-proxy",
      "reverse-proxy"
    ]
  },
  {
    "id": "lb-layers",
    "title": "四层负载均衡 / 七层负载均衡",
    "oneLineDiff": "四层按连接信息转发，七层理解应用协议后路由。",
    "items": [
      {
        "term": "四层负载均衡",
        "meaning": "根据地址、端口等信息分配连接，通常不看 HTTP 路径。"
      },
      {
        "term": "七层负载均衡",
        "meaning": "按路径、头和应用协议内容分配请求，需额外解析资源。"
      }
    ],
    "relatedKnowledgeIds": [
      "l4-lb",
      "l7-lb"
    ]
  },
  {
    "id": "rpc-thrift",
    "title": "RPC / Thrift",
    "oneLineDiff": "RPC 是远程调用范式，Thrift 是实现相关协议与工具的一种技术体系。",
    "items": [
      {
        "term": "RPC",
        "meaning": "让跨进程调用表现为接口，仍需处理超时、部分失败和未知结果。"
      },
      {
        "term": "Thrift",
        "meaning": "提供 IDL、代码生成及协议等能力，可用于构建 RPC。"
      }
    ],
    "relatedKnowledgeIds": [
      "rpc",
      "idl"
    ]
  },
  {
    "id": "replication-backup",
    "title": "主从复制 / 数据备份",
    "oneLineDiff": "复制同步当前变化，备份保存独立历史恢复点。",
    "items": [
      {
        "term": "主从复制",
        "meaning": "副本跟随主库变化，误删除可能同步到副本。"
      },
      {
        "term": "数据备份",
        "meaning": "按恢复目标保存历史数据与日志，需定期演练恢复。"
      }
    ],
    "relatedKnowledgeIds": [
      "rds",
      "backup"
    ]
  },
  {
    "id": "traffic-controls",
    "title": "限流 / 熔断 / 降级",
    "oneLineDiff": "限流管入口预算，熔断停故障调用，降级简化业务功能。",
    "items": [
      {
        "term": "限流",
        "meaning": "按速率、并发和成本拒绝超预算请求。"
      },
      {
        "term": "熔断",
        "meaning": "失败持续时停止调用，恢复阶段受控探测。"
      },
      {
        "term": "降级",
        "meaning": "提供业务允许的简化结果或关闭非核心功能。"
      }
    ],
    "relatedKnowledgeIds": [
      "rate-limit",
      "circuit-breaker",
      "degradation"
    ]
  },
  {
    "id": "primary-vs-replica",
    "title": "在线正本 / 修改副本",
    "oneLineDiff": "在线正本供消费读取，修改副本承接编辑、审批与灰度验证。",
    "items": [
      {
        "term": "在线正本",
        "meaning": "当前生效的已发布配置，更新通过受控版本切换完成。"
      },
      {
        "term": "修改副本",
        "meaning": "编辑中的候选配置，审批绑定其内容版本，通过后才可转正。"
      }
    ],
    "relatedKnowledgeIds": [
      "replica-canary-publish",
      "bc-db-isolation-cdc"
    ]
  },
  {
    "id": "ledger-vs-projection",
    "title": "不可变账本 / 聚合读模型",
    "oneLineDiff": "账本保留业务事实，读模型按事实投影并可以重建。",
    "items": [
      {
        "term": "不可变账本",
        "meaning": "追加原始流水与关联冲正，作为核对业务变动的事实依据。"
      },
      {
        "term": "聚合读模型",
        "meaning": "为查询组织余额、状态或统计，允许延迟并依靠重放恢复。"
      }
    ],
    "relatedKnowledgeIds": [
      "immutable-ledger-cqrs",
      "cross-system-reconciliation"
    ]
  },
  {
    "id": "exp-4c-vs-4b",
    "title": "在线流量分组 / 管理预览读取",
    "oneLineDiff": "消费请求稳定入组，管理读取保持实验样本纯净。",
    "items": [
      {
        "term": "在线流量分组",
        "meaning": "按稳定身份和实验规则确定分组，样本另按实际请求确认。"
      },
      {
        "term": "管理预览读取",
        "meaning": "读取配置或已有分组，预览指定变体时保留独立预览身份。"
      }
    ],
    "relatedKnowledgeIds": [
      "ab-experiment-4c-4b",
      "read-path-side-effects"
    ]
  },
  {
    "id": "pure-read-vs-side-effect",
    "title": "纯读接口 / 查询期写副作用",
    "oneLineDiff": "纯读只读取状态，带副作用的查询需要明确写入契约。",
    "items": [
      {
        "term": "纯读接口",
        "meaning": "读取已有事实，自动重试和预取保持业务状态稳定。"
      },
      {
        "term": "查询期写副作用",
        "meaning": "读取期间创建实例、签发凭证或记录计数，需要授权、幂等键与写入边界。"
      }
    ],
    "relatedKnowledgeIds": [
      "read-path-side-effects",
      "delayed-lottery-voucher"
    ]
  }
];
