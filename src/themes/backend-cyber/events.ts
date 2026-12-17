import type { EventPresentation } from '../types';

/** 选项键与结算含义逐项对应引擎事件；工程建议解释取舍。 */
export const events: Record<string, EventPresentation> = {
  "event_hot_key": {
    "title": "热点 Key 突发告警",
    "subtitle": "缓存与回源预算",
    "description": "单个商品键流量突然激增，缓存刚刚失效，回源队列不断拉长。临时保护与清理负担都能争取喘息，代价各不相同。",
    "knowledgeId": "hot-key",
    "options": {
      "a": {
        "label": "激进接入本地缓存",
        "effectSummary": "获得 1 个架构插件；英雄失去 5 点可用性。",
        "insightHint": "本地缓存降低单键压力，但多实例失效与数据新鲜度需要治理。"
      },
      "b": {
        "label": "清理脏节点",
        "effectSummary": "移除 1 张「染色巡逻兵」（有则移除）；英雄恢复 8 点可用性。",
        "insightHint": "清理无效负担后仍需监控回源并发，确认热点是否消退。"
      }
    }
  },
  "event_split_choice": {
    "title": "单库达到瓶颈",
    "subtitle": "选择数据扩展方向",
    "description": "读写压力逼近单实例容量，需要区分读瓶颈、写瓶颈和查询模型，再选择演进路径。",
    "knowledgeId": "horizontal-sharding",
    "options": {
      "a": {
        "label": "水平分库分表",
        "effectSummary": "随机升级 2 张未升级牌（不足则按剩余数量）；加入「双活穹顶」。",
        "insightHint": "先确定分片键，再处理跨片事务、聚合查询与迁移。"
      },
      "b": {
        "label": "先做读写分离",
        "effectSummary": "英雄恢复 8 点可用性。",
        "insightHint": "读副本扩展读取容量，写后读与复制延迟仍需处理。"
      },
      "c": {
        "label": "引入异构检索",
        "effectSummary": "获得 1 个架构插件；英雄失去 5 点可用性。",
        "insightHint": "检索副本需要版本校验、重放和全量重建能力。"
      }
    }
  },
  "event_lock_tradeoff": {
    "title": "库存扣减并发冲突",
    "subtitle": "缩小共享状态冲突",
    "description": "多个请求竞争同一份库存，旧值覆盖会破坏余额约束。选择条件更新或减少临界区负担。",
    "knowledgeId": "optimistic-lock",
    "options": {
      "a": {
        "label": "改用乐观锁 CAS",
        "effectSummary": "随机升级 2 张未升级牌（不足则按剩余数量）；英雄失去 3 点可用性。",
        "insightHint": "版本冲突需要重新读取计算并有界重试，检查受影响行数。"
      },
      "b": {
        "label": "收缩临界区",
        "effectSummary": "移除 1 张「链路透视」（有则移除）；英雄恢复 8 点可用性。",
        "insightHint": "把外部调用移出持锁区间，仍保持不变量的完整保护。"
      }
    }
  },
  "event_cache_pattern": {
    "title": "缓存一致性抉择",
    "subtitle": "选择失效与保护策略",
    "description": "缓存护住数据库，陈旧副本却让读取结果出现分歧。选择可靠失效与互斥回源，或把受限流量导向权威数据源。",
    "knowledgeId": "cache-aside",
    "options": {
      "a": {
        "label": "Cache Aside 加互斥保护",
        "effectSummary": "获得 1 个架构插件；加入「Mutex 互斥堡垒」。",
        "insightHint": "提交数据库后可靠失效缓存，同键回源合并无法单独保证强一致。"
      },
      "b": {
        "label": "降级直连稳定读取",
        "effectSummary": "英雄恢复 8 点可用性。",
        "insightHint": "直连数据库要同时限制并发，避免把缓存故障传给主库。"
      }
    }
  },
  "event_sharding_key": {
    "title": "分片键倾斜治理",
    "subtitle": "数据均匀与查询局部性",
    "description": "大租户占据单个热分片，其他分片仍有余量。重选分片键和拆分热分片都需要可验证的迁移步骤。",
    "knowledgeId": "sharding-key",
    "options": {
      "a": {
        "label": "重选分片键",
        "effectSummary": "移除 1 张「Hertz HTTP 网关」（有则移除）；随机升级 2 张未升级牌（不足则按剩余数量）。",
        "insightHint": "迁移期间管理新旧路由版本，并校验数据数量与内容。"
      },
      "b": {
        "label": "拆分热分片",
        "effectSummary": "加入「UDP 疾风信使」；英雄失去 3 点可用性。",
        "insightHint": "拆分策略需照顾查询模式，单个热键还需独立治理。"
      }
    }
  },
  "event_retry_storm": {
    "title": "下游超时重试风暴",
    "subtitle": "总预算与未知写入结果",
    "description": "下游变慢引发多层重试，额外流量继续挤占容量。控制失败路径并明确业务副作用。",
    "knowledgeId": "retry-backoff",
    "options": {
      "a": {
        "label": "接入熔断器与退避抖动",
        "effectSummary": "获得 1 个架构插件；英雄失去 5 点可用性。",
        "insightHint": "限制总尝试次数、总时长和半开探测数量。"
      },
      "b": {
        "label": "强制幂等令牌",
        "effectSummary": "随机升级 2 张未升级牌（不足则按剩余数量）；加入「Mutex 互斥堡垒」。",
        "insightHint": "唯一业务键与结果写入需原子绑定，幂等不等于无限重试。"
      },
      "c": {
        "label": "紧急降级非核心功能",
        "effectSummary": "英雄恢复 8 点可用性。",
        "insightHint": "简化结果遵守权限和资金约束，持续观察核心链路恢复。"
      }
    }
  },
  "event_replica_cutover": {
    "title": "大促在线改配置抉择",
    "subtitle": "正副本与灰度转正",
    "description": "活动正在承接高峰流量，运营提出配置修改。选择审批后的灰度发布，或先使用已验证的只读快照稳定服务。",
    "knowledgeId": "replica-canary-publish",
    "options": {
      "a": {
        "label": "走正副本审批与灰度转正",
        "effectSummary": "获得 1 个架构插件；加入「双生灰度卫」；英雄失去 3 点可用性。",
        "insightHint": "审批绑定副本版本，发布时校验在线版本并保留回滚入口。"
      },
      "b": {
        "label": "先切只读静态快照保稳",
        "effectSummary": "随机升级 2 张未升级牌（不足则按剩余数量）；英雄恢复 5 点可用性。",
        "insightHint": "快照先通过权限与有效期校验，再用于高峰读取。"
      }
    }
  },
  "event_ledger_reconcile": {
    "title": "跨系统账本对账告警",
    "subtitle": "事实流水与资产结果",
    "description": "业务流水显示已完成，资产系统记录仍有差异。先按业务键和结算时间核对事实，再选择冲正回补或清理后重放。",
    "knowledgeId": "cross-system-reconciliation",
    "options": {
      "a": {
        "label": "发起不可变冲正与自动回补",
        "effectSummary": "获得 1 个架构插件；加入「终局校准」；英雄失去 4 点可用性。",
        "insightHint": "保留原始记录，用关联冲正和幂等回补修复差异；结果未知时先查单。"
      },
      "b": {
        "label": "清理过期节点并回放流水",
        "effectSummary": "移除 1 张「染色巡逻兵」（有则移除）；英雄恢复 8 点可用性。",
        "insightHint": "读模型可以重建，资产发放仍按原业务键去重，保留账本事实。"
      }
    }
  }
};

events.diag_idl_breaking_change = {
  "title": "IDL 契约变更告警",
  "subtitle": "告警诊断台",
  "description": "结合监控信号选择最先执行的处置。字段编号被复用，旧客户端把新载荷解成错误状态。",
  "knowledgeId": "idl-compat",
  "knowledgeIds": [
    "rpc",
    "go-layered-boundary"
  ],
  "diagnostic": {
    "incidentCode": "IDL_BREAKING_CHANGE",
    "severity": "P1",
    "signals": [
      {
        "metric": "RPC 解码错误率",
        "value": "12%",
        "level": "crit",
        "clue": "日志频报 unmarshal type mismatch，全部集中在尚未升级的旧版客户端。"
      },
      {
        "metric": "发布版本",
        "value": "v2 刚切流",
        "level": "warn",
        "clue": "错误率曲线与 v2 切流时间点完全重合，旧版本实例未报错。"
      },
      {
        "metric": "数据库延迟",
        "value": "8ms",
        "level": "ok",
        "clue": "数据库读写延迟平稳，存储层当前健康，暂非主要瓶颈。"
      },
      {
        "metric": "字段编号",
        "value": "旧编号被复用",
        "level": "crit",
        "clue": "Proto/Thrift diff 显示原 tag=4 从 bool 改成了枚举，破坏了向前兼容。"
      }
    ],
    "optimalTip": "IDL 字段编号和已有语义保持稳定；新增字段先做双版本兼容测试。Go 解码入口显式处理未知枚举值并返回带原始值的错误，便于定位契约偏差。",
    "optimalCodeSnippet": "func decodeState(raw int32) (string, error) {\n    switch raw {\n    case 1:\n        return \"ready\", nil\n    case 2:\n        return \"done\", nil\n    default:\n        return \"\", fmt.Errorf(\"unknown state: %d\", raw)\n    }\n}"
  },
  "options": {
    "a": {
      "label": "回滚破坏性字段并做双版本兼容测试",
      "effectSummary": "下一战获得诊断收益。",
      "insightHint": "旧客户端可正常解码。下一战起手多抽 1 张，优先移除敌方 1 张「死锁铁链」。缺少该牌时改为移除费用最高的牌，同费取洗牌前排在最前的一张。"
    },
    "b": {
      "label": "扩大数据库连接池",
      "effectSummary": "失去 2 点可用性。",
      "insightHint": "解码失败发生在契约边界，连接池容量无法改变字段含义。"
    },
    "c": {
      "label": "只增加 RPC 重试",
      "effectSummary": "失去 2 点可用性。",
      "insightHint": "重试继续发送同样载荷，只会放大解码失败。"
    }
  }
};

events.diag_race_detector = {
  "title": "偶发 panic 排查",
  "subtitle": "告警诊断台",
  "description": "结合监控信号选择最先执行的处置。两个请求都读到剩余一份资源，各自成功扣减导致负数。",
  "knowledgeId": "race-condition",
  "knowledgeIds": [
    "table-driven-test",
    "critical-section",
    "concurrency-parallelism"
  ],
  "diagnostic": {
    "incidentCode": "RACE_DETECTOR",
    "severity": "P1",
    "signals": [
      {
        "metric": "panic",
        "value": "concurrent map writes",
        "level": "crit",
        "clue": "stderr 报错 fatal error: concurrent map writes，无法被普通 recover 捕获。"
      },
      {
        "metric": "并发数",
        "value": "800",
        "level": "warn",
        "clue": "高峰并发把共享 map 读写窗口放大，并发越高崩溃越频繁。"
      },
      {
        "metric": "竞态检查",
        "value": "测试流水线缺失",
        "level": "crit",
        "clue": "CI 未启用 -race 竞态检测，导致共享内存竞争逃逸到线上。"
      },
      {
        "metric": "单请求测试",
        "value": "通过",
        "level": "ok",
        "clue": "串行单测路径完全正常，说明单次业务逻辑无误，问题在并发竞争。"
      }
    ],
    "optimalTip": "用 go test -race 复现共享内存竞态，并在同一临界区保护读取、校验与写入。跨实例库存扣减交给数据库条件更新，以受影响行数判断是否成功。",
    "optimalCodeSnippet": "func reserve(ctx context.Context, id int64) error {\n    result, err := db.ExecContext(ctx,\n        \"UPDATE stock SET n=n-1 WHERE id=? AND n>0\", id)\n    if err != nil {\n        return err\n    }\n    return requireOneRow(result)\n}"
  },
  "options": {
    "a": {
      "label": "提高 recover 覆盖率",
      "effectSummary": "失去 2 点可用性。",
      "insightHint": "recover 无法消除共享内存竞态，状态仍可能被破坏。"
    },
    "b": {
      "label": "复现共享写入并执行 go test -race",
      "effectSummary": "下一战获得诊断收益。",
      "insightHint": "竞态检测定位共享写入，在临界区完整保护后下一战获得 5 点护甲。"
    },
    "c": {
      "label": "增加工作协程",
      "effectSummary": "失去 2 点可用性。",
      "insightHint": "更多写入者扩大竞争窗口，偶发失败会更加频繁。"
    }
  }
};

events.diag_online_ddl_lock = {
  "title": "DDL 锁等待扩散",
  "subtitle": "告警诊断台",
  "description": "结合监控信号选择最先执行的处置。加索引等待元数据锁，后续查询排队导致接口超时。",
  "knowledgeId": "online-ddl-migration",
  "knowledgeIds": [
    "long-tx-lock"
  ],
  "diagnostic": {
    "incidentCode": "ONLINE_DDL_LOCK",
    "severity": "P0",
    "signals": [
      {
        "metric": "接口 P99",
        "value": "8s",
        "level": "crit",
        "clue": "所有订单查询与写入卡在获取连接后等待 SQL 返回，而非业务计算。"
      },
      {
        "metric": "元数据锁队列",
        "value": "140",
        "level": "crit",
        "clue": "SHOW PROCESSLIST 显示大量查询堵在 Waiting for table metadata lock。"
      },
      {
        "metric": "最老事务",
        "value": "900s",
        "level": "warn",
        "clue": "一个 15 分钟未提交的慢查询事务一直持有着表的共享元数据锁。"
      },
      {
        "metric": "CPU",
        "value": "22%",
        "level": "ok",
        "clue": "CPU 使用率很低，说明系统是在等锁阻塞，不是算力打满。"
      }
    ],
    "optimalTip": "在线 DDL 仍需获取元数据锁。先取消等待中的 DDL 并处理长事务，再在同一 sql.Conn 设置短锁等待预算，用 context 超时和错误上下文控制变更。",
    "optimalCodeSnippet": "func addIndex(ctx context.Context, conn *sql.Conn) error {\n    _, err := conn.ExecContext(ctx, \"SET SESSION lock_wait_timeout=2\")\n    if err != nil { return err }\n    ddlCtx, cancel := context.WithTimeout(ctx, 30*time.Second)\n    defer cancel()\n    _, err = conn.ExecContext(ddlCtx,\n        \"ALTER TABLE orders ADD INDEX idx_user_time(user_id, created_at), ALGORITHM=INPLACE, LOCK=NONE\")\n    if err != nil { return fmt.Errorf(\"online index: %w\", err) }\n    return nil\n}"
  },
  "options": {
    "a": {
      "label": "继续并发重试 DDL",
      "effectSummary": "失去 2 点可用性。",
      "insightHint": "等待 DDL 增加排队，事务持锁原因仍然存在。"
    },
    "b": {
      "label": "扩容接口实例",
      "effectSummary": "失去 2 点可用性。",
      "insightHint": "更多实例会继续挤占锁队列，数据库阻塞保持原状。"
    },
    "c": {
      "label": "取消等待 DDL 并处理长事务，再用短锁预算变更",
      "effectSummary": "下一战获得诊断收益。",
      "insightHint": "阻塞解除。下一战敌方初始生命降低 5 点，优先移除敌方 1 张「锁表长事务」。缺少该牌时改为移除费用最高的牌，同费取洗牌前排在最前的一张。"
    }
  }
};

events.diag_redis_bigkey = {
  "title": "缓存延迟尖刺",
  "subtitle": "告警诊断台",
  "description": "结合监控信号选择最先执行的处置。一次读取大集合占满网络和解码内存，其他请求被拖慢。",
  "knowledgeId": "big-key",
  "knowledgeIds": [
    "cache-breakdown",
    "cache-avalanche"
  ],
  "diagnostic": {
    "incidentCode": "REDIS_BIGKEY",
    "severity": "P1",
    "signals": [
      {
        "metric": "Redis P99",
        "value": "220ms",
        "level": "crit",
        "clue": "slowlog 显示单条 HGETALL 阻塞事件循环，连带拖慢同分片其他小请求。"
      },
      {
        "metric": "单键返回体",
        "value": "32MB",
        "level": "crit",
        "clue": "热 Key 序列化体积高达 32MB，每次读取都在挤爆网卡与 Go GC 内存。"
      },
      {
        "metric": "回源并发",
        "value": "600",
        "level": "warn",
        "clue": "少量失效瞬间即涌出 600 路同 Key 回源，缺乏并发合并与限流。"
      },
      {
        "metric": "命中率",
        "value": "99%",
        "level": "ok",
        "clue": "整体缓存命中率依然高达 99%，暂未发生大面积穿透或雪崩。"
      }
    ],
    "optimalTip": "在 Go 写入边界校验序列化后的载荷大小，超过预算时返回明确错误并按业务维度拆分大 Key；读取端限制批量大小，热点回源用 Singleflight 合并并限制总并发。",
    "optimalCodeSnippet": "func put(ctx context.Context, key string, value any) error {\n    body, err := json.Marshal(value)\n    if err != nil {\n        return err\n    }\n    if len(body) > 64*1024 {\n        return ErrTooLarge\n    }\n    return store.Put(ctx, key, body)\n}"
  },
  "options": {
    "a": {
      "label": "拆分大 Key 并限制回源并发，热点用 Singleflight 合并",
      "effectSummary": "下一战获得诊断收益。",
      "insightHint": "大载荷拖慢事件循环；拆分与合并回源共同保护后端，下一战削弱敌方 6 点生命。"
    },
    "b": {
      "label": "统一所有 Key 过期时间",
      "effectSummary": "失去 2 点可用性。",
      "insightHint": "统一过期时间会把热点问题扩大成缓存雪崩。"
    },
    "c": {
      "label": "直接删除全部缓存",
      "effectSummary": "失去 2 点可用性。",
      "insightHint": "集中失效会瞬间放大回源流量，先限制并发再分批处理。"
    }
  }
};

events.diag_golden_five_min = {
  "title": "零点黄金五分钟",
  "subtitle": "告警诊断台",
  "description": "结合监控信号选择最先执行的处置。零点 P99 和错误率同时上升，多人盲目改配置扩大故障。",
  "knowledgeId": "golden-five-min-sop",
  "knowledgeIds": [
    "metrics",
    "deployment"
  ],
  "diagnostic": {
    "incidentCode": "GOLDEN_FIVE_MIN",
    "severity": "P0",
    "signals": [
      {
        "metric": "P99",
        "value": "2.8s",
        "level": "crit",
        "clue": "零点整刚过延迟飙升 15 倍，且恰好紧跟 23:55 的一次配置推送。"
      },
      {
        "metric": "流量",
        "value": "基线十倍",
        "level": "crit",
        "clue": "瞬时洪峰突破入口承载上限，非核心接口正在抢占核心链路配额。"
      },
      {
        "metric": "错误率",
        "value": "18%",
        "level": "crit",
        "clue": "大量 context deadline exceeded 告警，下游超时已被反复放大。"
      },
      {
        "metric": "连接池使用率",
        "value": "98%",
        "level": "crit",
        "clue": "连接池几近耗尽，盲目重启或重度采样只会雪上加霜，需优先止血。"
      }
    ],
    "optimalTip": "冻结变更并按时间线核对流量、延迟、错误率与饱和度。Go 入口先鉴权和限流，再为核心调用设置 context 截止时间，持续验证限流或回滚后的恢复情况。",
    "optimalCodeSnippet": "func admit(ctx context.Context, req Request) (Reply, error) {\n    if err := authorize(ctx, req); err != nil { return Reply{}, err }\n    if !limiter.Allow() { return Reply{}, ErrOverloaded }\n    callCtx, cancel := context.WithTimeout(ctx, 200*time.Millisecond)\n    defer cancel()\n    result, err := core.Handle(callCtx, req)\n    if err != nil { return Reply{}, fmt.Errorf(\"core: %w\", err) }\n    return result, nil\n}"
  },
  "options": {
    "a": {
      "label": "先全量采集一分钟堆栈",
      "effectSummary": "失去 2 点可用性。",
      "insightHint": "大规模采集会继续消耗拥塞资源，先执行有回退条件的止血动作。"
    },
    "b": {
      "label": "冻结变更，限流并回滚近期发布，核对四指标恢复",
      "effectSummary": "下一战获得诊断收益。",
      "insightHint": "服务恢复。下一战开局获得 5 点护甲，优先移除敌方 1 张「超时洪流」。缺少该牌时改为移除费用最高的牌，同费取洗牌前排在最前的一张。"
    },
    "c": {
      "label": "先重启全部实例",
      "effectSummary": "失去 2 点可用性。",
      "insightHint": "同时重启会清空可用容量，恢复期间更难承接核心流量。"
    }
  }
};

events.diag_pprof_flamegraph = {
  "title": "CPU 热点定位",
  "subtitle": "告警诊断台",
  "description": "结合监控信号选择最先执行的处置。CPU 与协程数猛增，只扩容让重复编码热点继续消耗预算。",
  "knowledgeId": "pprof-flamegraph",
  "knowledgeIds": [
    "postmortem-5why"
  ],
  "diagnostic": {
    "incidentCode": "PPROF_FLAMEGRAPH",
    "severity": "P1",
    "signals": [
      {
        "metric": "CPU",
        "value": "96%",
        "level": "crit",
        "clue": "用户态 CPU 持续逼近 100%，大部分算力消耗在应用进程内部计算。"
      },
      {
        "metric": "Goroutine",
        "value": "8000",
        "level": "crit",
        "clue": "请求处理变慢导致协程堆积，盲目调高并行度只会加剧调度争抢。"
      },
      {
        "metric": "火焰图宽栈",
        "value": "重复 JSON 编码 64%",
        "level": "crit",
        "clue": "pprof 火焰图宽栈锁定在高频循环内的重复 json.Marshal，结果其实可复用。"
      },
      {
        "metric": "数据库 P99",
        "value": "12ms",
        "level": "ok",
        "clue": "数据库查询延迟仅 12ms，存储与索引状态健康，暂非主要瓶颈。"
      }
    ],
    "optimalTip": "从受限诊断入口采集有时限的 CPU profile，确保 StopCPUProfile 与定时器清理。依据火焰图减少重复编码，用同一负载对比 CPU、延迟和分配量，补充回归验证。",
    "optimalCodeSnippet": "func captureCPU(ctx context.Context, out io.Writer) error {\n    if err := pprof.StartCPUProfile(out); err != nil { return err }\n    defer pprof.StopCPUProfile()\n    timer := time.NewTimer(10 * time.Second)\n    defer timer.Stop()\n    select {\n    case <-ctx.Done(): return ctx.Err()\n    case <-timer.C: return nil\n    }\n}"
  },
  "options": {
    "a": {
      "label": "在受限诊断入口采样，复用编码结果并用同负载验证",
      "effectSummary": "下一战获得诊断收益。",
      "insightHint": "同负载对比验证热点下降，再记录因果和回归项；下一战多抽 1 张并削弱敌方 4 点生命。"
    },
    "b": {
      "label": "先新增数据库索引",
      "effectSummary": "失去 2 点可用性。",
      "insightHint": "证据指向编码热点，增加索引无法减少重复序列化。"
    },
    "c": {
      "label": "只调高 GOMAXPROCS",
      "effectSummary": "失去 2 点可用性。",
      "insightHint": "提高并行度无法消除重复工作，还可能增加调度竞争。"
    }
  }
};
events.event_entry_boundary = {
  "title": "接入链路分层",
  "subtitle": "架构决策",
  "description": "网关校验、发现列表与 RPC 截止时间需要连成稳定调用链。",
  "knowledgeId": "api-gateway",
  "knowledgeIds": [
    "service-discovery",
    "rpc",
    "go-layered-boundary"
  ],
  "options": {
    "a": {
      "label": "升级接入边界",
      "effectSummary": "随机升级 1 张牌。",
      "insightHint": "在网关拒绝非法请求，把剩余超时预算传给下游，观察入口错误率。"
    },
    "b": {
      "label": "保留稳定实例路由",
      "effectSummary": "恢复 6 点可用性。",
      "insightHint": "维持现有实例分配，减少连接抖动，留意热点实例的排队时长。"
    },
    "c": {
      "label": "接入隔离插件",
      "effectSummary": "获得 1 个架构插件，失去 3 点可用性。",
      "insightHint": "隔开慢调用与核心请求的连接池，代价是每个池可用的连接更少。"
    }
  }
};
events.event_concurrency_contract = {
  "title": "并发共享状态约定",
  "subtitle": "架构决策",
  "description": "并发描述任务交错，并行依赖执行资源；共享状态需要清晰保护范围。",
  "knowledgeId": "critical-section",
  "knowledgeIds": [
    "race-condition",
    "concurrency-parallelism",
    "table-driven-test"
  ],
  "options": {
    "a": {
      "label": "缩小临界区并补测试",
      "effectSummary": "随机升级 1 张牌。",
      "insightHint": "把慢 I/O 移到锁外，用竞态检测验证共享数据的读写边界。"
    },
    "b": {
      "label": "限制并发预算",
      "effectSummary": "恢复 6 点可用性。",
      "insightHint": "给并发任务设上限，避免耗尽连接池，峰值时请求可能排队。"
    },
    "c": {
      "label": "接入竞态诊断插件",
      "effectSummary": "获得 1 个架构插件，失去 3 点可用性。",
      "insightHint": "记录锁竞争和阻塞栈。采样会占用额外算力，优先覆盖高峰时段。"
    }
  }
};
events.event_index_route = {
  "title": "读链路执行计划",
  "subtitle": "架构决策",
  "description": "联合索引遵循查询前缀，覆盖读取减少回表，读副本承担读取并显式处理延迟。",
  "knowledgeId": "composite-index",
  "knowledgeIds": [
    "index-lookup",
    "read-write-split"
  ],
  "options": {
    "a": {
      "label": "优化联合索引",
      "effectSummary": "随机升级 1 张牌。",
      "insightHint": "按等值条件和范围条件排列索引列，用执行计划核对扫描行数。"
    },
    "b": {
      "label": "稳定主库读取",
      "effectSummary": "恢复 6 点可用性。",
      "insightHint": "主库直读能获得刚写入的数据，需预留足够的读写容量。"
    },
    "c": {
      "label": "接入查询插件",
      "effectSummary": "获得 1 个架构插件，失去 3 点可用性。",
      "insightHint": "跟踪慢查询和回表次数，再决定哪些字段值得放进覆盖索引。"
    }
  }
};
events.event_consistency_recovery = {
  "title": "分片一致性对账",
  "subtitle": "架构决策",
  "description": "两阶段提交依赖协调与恢复；结果未知时先查单，再幂等补偿并核对事实。",
  "knowledgeId": "compensation",
  "knowledgeIds": [
    "two-phase-commit",
    "cross-system-reconciliation"
  ],
  "options": {
    "a": {
      "label": "完善状态恢复",
      "effectSummary": "随机升级 1 张牌。",
      "insightHint": "持久化中间状态，恢复时按事务编号续做，防止重复提交。"
    },
    "b": {
      "label": "对账后恢复服务",
      "effectSummary": "恢复 6 点可用性。",
      "insightHint": "先核对两侧流水再恢复写入，能降低重复扣减风险，但恢复更慢。"
    },
    "c": {
      "label": "接入对账插件",
      "effectSummary": "获得 1 个架构插件，失去 3 点可用性。",
      "insightHint": "让对账任务标出差异，补偿前再次核对业务编号与最终状态。"
    }
  }
};
events.event_release_drill = {
  "title": "灰度与影子演练",
  "subtitle": "架构决策",
  "description": "影子流量全链路隔离存储与副作用；灰度按指标扩量并保留一键回滚。",
  "knowledgeId": "deployment",
  "knowledgeIds": [
    "shadow-load-test",
    "lane",
    "rollback"
  ],
  "options": {
    "a": {
      "label": "升级灰度回滚方案",
      "effectSummary": "随机升级 1 张牌。",
      "insightHint": "逐批扩大新版本流量，错误率或尾延迟超过阈值就回滚。"
    },
    "b": {
      "label": "保持当前稳定版本",
      "effectSummary": "恢复 6 点可用性。",
      "insightHint": "保留稳定版本可以缩小故障范围，新路径的容量仍待验证。"
    },
    "c": {
      "label": "接入发布插件",
      "effectSummary": "获得 1 个架构插件，失去 3 点可用性。",
      "insightHint": "用影子流量比较两版结果，写入独立环境，避免重复触发真实操作。"
    }
  }
};
events.event_failover_drill = {
  "title": "单点故障切换",
  "subtitle": "架构决策",
  "description": "探测主节点失效后按仲裁切换，核对写入归属和数据恢复点。",
  "knowledgeId": "spof",
  "knowledgeIds": [
    "failover",
    "postmortem-5why"
  ],
  "options": {
    "a": {
      "label": "演练切换与回切",
      "effectSummary": "随机升级 1 张牌。",
      "insightHint": "切换前先隔离旧主，回切前核对复制位点和未同步的写入。"
    },
    "b": {
      "label": "保留已验证读路径",
      "effectSummary": "恢复 6 点可用性。",
      "insightHint": "沿用已验证的副本读取，标明可接受的数据延迟，暂停风险写入。"
    },
    "c": {
      "label": "接入故障恢复插件",
      "effectSummary": "获得 1 个架构插件，失去 3 点可用性。",
      "insightHint": "按日志位点回放并测量恢复耗时，定期验证备份是否可用。"
    }
  }
};
