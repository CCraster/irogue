import type { CardPresentation } from '../types';

function card(rarity: CardPresentation['rarity'], name: string, rulesText: string, analogy: string, flavorText: string,
  iconKey: string, accentTag: string, knowledgeId: string, shortEffect: string, artId: string): CardPresentation {
  return { rarity, name, rulesText, analogy, flavorText, iconKey, accentTag, knowledgeId, shortEffect,
    artPath: `/assets/themes/backend-cyber/cards/${artId}.webp` };
}

export const cards: Record<string, CardPresentation> = {
  unit_hpa_autoscaler_3_2_3: card('rare', '弹性扩容节点',
    '嘲讽。入场时，每有一个其他友方节点，自身就获得 +1/+1。若至少有两个，再召唤一个 1/1 突袭节点。',
    '副本随负载扩展，把冲向前排的压力分摊到新节点。', '负载攀升，副本就位。',
    'hpa-autoscaler', '水平自动扩缩容', 'k8s-replica', '嘲讽 · 每个友方 +1/+1 · 满两友军增援', 'unit_hpa_autoscaler_3_2_3'),
  spell_canary_fanout_2: card('epic', '灰度扇出指令',
    '所有友方节点获得 +1/+1。若场上至少有 3 个友方节点，再抽 1 张牌并获得 1 点算力。',
    '拆分任务时留足并发余量，让多路请求同时推进。', '分批放量，齐步前进。',
    'canary-fanout', '扇出并发预算', 'concurrency-budget', '全队 +1/+1 · 满 3 抽 1 回 1 算力', 'spell_canary_fanout_2'),
  spell_graceful_drain_1: card('rare', '优雅摘流回收',
    '回收一个友方节点，立即触发其宕机效果，随后抽 1 张牌并获得 1 点算力。',
    '取消信号传到任务末端，收尾完成后资源归还队伍。', '先摘流，再收尾。',
    'graceful-drain', '上下文取消', 'context', '回收友方触发宕机 · 抽 1 回 1 算力', 'spell_graceful_drain_1'),
  unit_gc_reaper_5_4_4: card('legendary', 'GC 回收清道夫',
    '突袭。本回合每阵亡一个友方节点，费用减 1，最低 1。入场时，按本回合阵亡友方节点总数，一次性对全体敌方节点造成等量伤害，每个阵亡节点使自身 +1/+1。',
    '协程退出后释放持有的引用，清道夫才有机会收回内存。', '任务有终点，资源有归处。',
    'gc-reaper', '协程泄漏与回收', 'goroutine-leak', '突袭 · 每阵亡一友方减 1 费、群伤 1 并成长', 'unit_gc_reaper_5_4_4'),
  unit_shield_reflector_3_2_4: card('rare', '反压熔断哨卫',
    '护盾。每当任意友方节点破盾时，对随机敌方角色造成 2 点伤害，己方英雄获得 1 点护甲。',
    '网格代理感知过载，及时拒绝请求，为服务留出余量。', '压力抵达边界，反击随即开始。',
    'shield-reflector', '服务网格熔断', 'service-mesh', '护盾 · 友方破盾随机打 2 并获 1 护甲', 'unit_shield_reflector_3_2_4'),
  spell_circuit_counter_3: card('epic', '熔断护盾回响',
    '使一个友方节点获得护盾和 +1/+2。若本回合已有友方节点破盾，再对全体敌方节点造成 2 点伤害并抽 1 张牌。',
    '相同请求共享一次执行结果，一道护盾就能挡下整波重复访问。', '一次执行，众人共享。',
    'circuit-counter', '相同请求合并', 'singleflight', '护盾 +1/+2 · 本回合破盾则群伤 2 抽 1', 'spell_circuit_counter_3'),
  spell_armor_slam_2: card('rare', '背压护甲重炮',
    '己方英雄获得 2 点护甲，随后对一个敌方角色造成等同于当前护甲的伤害，至少 2 点。',
    '入口限流为关键任务留出余量，积蓄的护甲决定反击力度。', '稳住入口，集中火力。',
    'armor-slam', '限流与背压', 'rate-limit', '护甲 +2 · 按当前护甲打击敌方角色', 'spell_armor_slam_2'),
  unit_fortress_bastion_5_3_7: card('legendary', '多活堡垒炮台',
    '嘲讽。入场时，己方英雄获得 4 点护甲，随后对全体敌方节点造成当前护甲一半的伤害，向下取整，至少 1 点。',
    '多个故障域共同承压，堡垒把冗余容量转成持续火力。', '各守一地，协同开火。',
    'fortress-bastion', '异地多活容灾', 'multi-active', '嘲讽 · 护甲 +4 · 按一半护甲造成群伤', 'unit_fortress_bastion_5_3_7'),
  unit_frost_sentinel_2_2_3: card('rare', '冰晶锁哨卫',
    '每当一个敌方节点被冻结时，己方英雄获得 2 点护甲，本节点获得 +1/+1。',
    '对手陷入循环等待，哨卫趁机加固防线。', '等待越久，冰层越厚。',
    'frost-sentinel', '死锁与循环等待', 'deadlock', '敌方被冻结时自身 +1/+1，护甲 +2', 'unit_frost_sentinel_2_2_3'),
  spell_cryo_shatter_4: card('legendary', '零度事务碎裂',
    '对每个已冻结的敌方节点造成 5 点伤害，每命中一个获得 1 点算力。冻结其余敌方节点至其下个回合结束。',
    '中止困在死锁中的事务，释放占用的执行资源。', '打破等待环，释放算力。',
    'cryo-shatter', '死锁检测与回滚', 'deadlock', '已冻结的各打 5 回 1 算力 · 冻结其余敌方', 'spell_cryo_shatter_4'),
  spell_pipeline_zero_0: card('rare', '流水线热键脚本',
    '本回合所有指令费用减 1，最低 0，包含随后抽到的指令。若本回合此前已打出指令，再抽 1 张牌。',
    '沿调用链定位耗时步骤，省下的时间留给后续指令。', '追踪一次，步步提速。',
    'pipeline-zero', '分布式链路追踪', 'tracing', '本回合指令减 1 费 · 此前出过指令则抽 1', 'spell_pipeline_zero_0'),
  unit_script_runner_3_2_3: card('epic', '自动化脚本执行器',
    '入场时，本回合每已打出一张指令，就对随机敌方角色造成 2 点伤害。至少 1 次，最多 5 次。',
    '配置逐条生效，执行器按已下发的指令连续出击。', '按序加载，逐条执行。',
    'script-runner', '动态配置下发', 'dynamic-config', '入场按本回合指令数随机打 2，共 1 至 5 次', 'unit_script_runner_3_2_3'),
  enemy_zombie_coro_1_2_1: card('rare', '僵尸协程', '突袭：上场当回合可攻击敌方节点。',
    '失去退出信号的协程滞留前线，一次次扑向新来的节点。', '请求早已离去，它还在等待。',
    'enemy-zombie-coro', '协程泄漏', 'goroutine-leak', '突袭', 'enemy_zombie_coro_1_2_1'),
  enemy_full_scan_2_1_4: card('rare', '扫库巨像', '嘲讽：敌方必须先攻击嘲讽节点。',
    '巨像逐行碾过数据，庞大的扫描队列堵住了战场去路。', '每一行，都要看一眼。',
    'enemy-full-scan', '全表扫描', 'full-table-scan', '嘲讽', 'enemy_full_scan_2_1_4'),
  enemy_penetration_wave_2: card('rare', '穿透冲击', '对一个敌方角色造成 2 点伤害，抽 1 张牌。',
    '空键请求穿过缓存直击后排，接踵而来的探测继续寻找缺口。', '查无此键，冲击照来。',
    'enemy-penetration-wave', '缓存穿透', 'cache-penetration', '对目标打 2 · 抽 1', 'enemy_penetration_wave_2'),
  enemy_retry_storm_3: card('rare', '重试风暴', '召唤两个 1/1 脏请求包。',
    '失败请求在同一刻重返入口，叠成占满战线的风暴。', '一次超时，千声回响。',
    'enemy-retry-storm', '重试风暴', 'retry-backoff', '召唤两个 1/1 脏请求包', 'enemy_retry_storm_3'),
  enemy_mem_leak_3_2_4: card('rare', '泄漏软泥', '宕机：召唤一个 1/1 脏请求包。',
    '残留引用裹住滞留协程，软泥碎裂后仍留下占用资源的残片。', '清走一团，还有一块。',
    'enemy-mem-leak', '协程与内存泄漏', 'goroutine-leak', '宕机：招 1/1 脏请求包', 'enemy_mem_leak_3_2_4'),
  enemy_deadlock_chain_3: card('rare', '死锁铁链', '对一个敌方节点造成 1 点伤害，并冻结至其下个回合结束。',
    '环形等待扣紧铁链，目标在相互持锁中停下攻势。', '等你放手，等我放手。',
    'enemy-deadlock-chain', '死锁', 'deadlock', '打 1 并冻结目标', 'enemy_deadlock_chain_3'),
  enemy_timeout_flood_4: card('epic', '超时洪流', '对所有敌方节点造成 2 点伤害。',
    '瞬时请求越过处理余量，积压的超时洪流同时拍向整条防线。', '队列涨满，警报连成潮。',
    'enemy-timeout-flood', '瞬时洪峰', 'traffic-spike', '敌方全场打 2', 'enemy_timeout_flood_4'),
  enemy_split_pulse_5_4_5: card('epic', '脑裂双魂', '护盾。入场：对所有敌方节点造成 1 点伤害。',
    '分区两端各执主权，冲突指令化作震荡全场的双重脉冲。', '两道王令，一片裂土。',
    'enemy-split-pulse', '分布式脑裂', 'split-brain', '护盾 · 入场全场打 1', 'enemy_split_pulse_5_4_5'),
  token_rush_1_1: card('common', '游离协程', '突袭：上场当回合可攻击敌方节点。',
    '轻量协程一经调度便奔赴战线，小小节点也能抢下先手。', '跑得快，也要记得退出。', 'goroutine-spark', 'Goroutine 轻量协程', 'go-goroutine', '突袭', 'unit_rush_1_1'),
  token_copy_2_2: card('common', 'K8s 容器副本', '突袭：上场当回合可攻击敌方节点。',
    '就绪副本接过倒下者的位置，让战线始终有人接班。', '镜像一样，接班有序。', 'container-copy', 'K8s 副本调谐', 'k8s-replica', '突袭', 'unit_death_summon_4_3_3'),
  token_taunt_2_2: card('common', '异地灾备节点', '嘲讽：敌方必须先攻击嘲讽节点。',
    '异地灾备接住故障转移的流量，替主阵地扛下下一轮冲击。', '另一座机房，还亮着灯。', 'replica-beacon', '异地多活容灾', 'multi-active', '嘲讽', 'unit_big_shield_7_5_7'),
  token_boss_1_1: card('common', '脏请求包', '普通请求节点，无附加特效。',
    '异常字段混进请求队列，化作挤占战场的小股杂兵。', '字段很多，合法的很少。', 'dirty-packet', '输入校验', 'dirty-request', '普通请求节点', 'spell_dmg_draw_2_1'),
  token_boss_3_2: card('common', '洪峰脉冲包', '突袭：上场当回合可攻击敌方节点。',
    '瞬时洪峰抢占处理能力，如疾冲而来的高压突击队。', '零点刚到，风扇先醒。', 'traffic-pulse', '突发流量洪峰', 'traffic-spike', '突袭', 'spell_spawn_two_3'),
  unit_rush_1_1: card('common', 'Goroutine 轻兵', '突袭。', '小栈启动的协程轻装上阵，用微薄算力换取迅速出击。', '栈很轻，责任可不轻。', 'goroutine-blade', 'Goroutine 轻量协程', 'go-goroutine', '突袭', 'unit_rush_1_1'),
  unit_taunt_1_3: card('common', 'Hertz HTTP 网关', '嘲讽：敌方必须先攻击嘲讽节点。',
    'HTTP 网关守住入口，所有来袭请求先过它的校验关。', '先过校验，再谈业务。', 'hertz-gate', 'Hertz HTTP 接入', 'hertz', '嘲讽', 'unit_taunt_1_3'),
  unit_shield_2_2: card('common', 'Redis 热缓存', '护盾：抵挡下一次伤害。',
    '热数据挡在数据库之前，缓存命中便卸去一次回源冲击。', '热数据在手，数据库少抖。', 'redis-cache', 'Redis 热数据缓存', 'redis', '护盾', 'unit_shield_2_2'),
  unit_onplay_draw_2_1: card('common', 'Kafka 信使', '入场：抽 1 张牌。',
    '消费组接过队列里的下一条消息，入场便带来一份待办情报。', '消息可以重来，副作用要算清。', 'kafka-inbox', 'Kafka 消费组', 'kafka', '入场：抽 1 张牌', 'unit_onplay_draw_2_1'),
  unit_van_2_3: card('common', '染色巡逻兵', '入场时若己方没有其他节点，获得护盾。', '染色标记指引巡逻兵走专属链路，在隔离泳道中稳步推进。', '认准染色标，走好自己的道。', 'lane-lane', '泳道隔离', 'lane', '空场入场获得护盾', 'unit_van_2_3'),
  unit_taunt_3_2_5: card('common', '令牌桶限流闸', '嘲讽：敌方必须先攻击嘲讽节点。',
    '令牌桶在入口拦住超预算的洪流，为后排守住承载余量。', '队伍有上限，机房有明天。', 'rate-limit-valve', '令牌桶限流', 'rate-limit', '嘲讽', 'unit_taunt_3_2_5'),
  unit_onplay_dmg_3_3_2: card('common', 'Kitex 箭手', '入场：对一个角色造成 2 点伤害。',
    '一次定向 RPC 越过服务边界，入场即向目标发出精准指令。', '调用发出去了，超时也要带上。', 'kitex-call', 'Kitex RPC 框架', 'kitex', '入场：对目标打 2', 'unit_onplay_dmg_3_3_2'),
  spell_dmg_1_2: card('common', '一键直击', '对一个角色造成 2 点伤害。连击：若本回合已打出其他卡牌，对该目标额外造成 1 点伤害。', '生成客户端与治理能力汇入一次调用，一键便将指令送达目标。', '调用一行，边界要想周全。', 'rpc-wrapper-bolt', '一站式 RPC 封装', 'rpc-wrapper', '伤害 2 · 连击额外伤害 1', 'spell_dmg_1_2'),
  spell_buff_2: card('common', '热更超频', '使一个友方节点获得 +2 攻击和 +2 生命。',
    '新参数沿监听通道即时生效，如为在场节点拨高性能档位。', '配置改了，版本也记上。', 'dynamic-config-sliders', '动态配置中心', 'dynamic-config', '使友方节点 +2/+2', 'spell_buff_2'),
  spell_draw_2: card('common', '链路透视', '抽 2 张牌。',
    '串起沿途调用与耗时，迷雾中的故障线索便化作手中情报。', '先看证据，再猜故障。', 'tracing-trace', '全链路追踪', 'tracing', '抽 2 张牌', 'spell_draw_2'),
  spell_aoe_3_2: card('common', 'Context 断流', '对所有敌方节点造成 2 点伤害。',
    '取消信号沿父子任务链扩散，一道指令让整列任务收工。', '上游收工，下游请查 Done。', 'context-cancel', 'Context 取消传播', 'context', '敌方全场节点打 2', 'spell_aoe_3_2'),
  unit_death_summon_4_3_3: card('common', 'K8s 副本集', '宕机：召唤 1 个 2/2 突袭节点。',
    '控制器追平期望副本数，倒下一台便有接替者重返战线。', '这台停了，期望副本数还在。', 'k8s-replicaset', 'K8s 副本调谐', 'k8s-replica', '宕机：招 2/2 突袭', 'unit_death_summon_4_3_3'),
  unit_onplay_spawn_2_1_1: card('rare', 'GMP 调度器', '入场：召唤 1 个 1/1 突袭节点。',
    '调度器把可运行协程交给空闲执行资源，随队派出一名轻兵。', '有空的 P，接下一位。', 'gmp-scheduler', 'GMP 调度模型', 'gmp', '入场：招 1/1 突袭', 'unit_onplay_spawn_2_1_1'),
  spell_spawn_two_3: card('rare', 'go func() 并发潮', '召唤 2 个 2/2 突袭节点。过载 1：下回合锁定 1 算力。',
    '集中启动的协程涌向前线，眼前的爆发占用了下一轮资源。', '一时并发爽，排队迟早长。', 'concurrency-wave', '协程并发预算', 'concurrency-budget', '招两个 2/2 突袭 · 过载 1', 'spell_spawn_two_3'),
  unit_aura_atk_3_2_3: card('rare', 'Channel 通信总线', '在场时，其他友方节点 +1 攻击。',
    '通道接通任务交接，让各自为战的节点持续协同出击。', '消息送到，配合才到。', 'channel-bus', 'Channel 通信', 'channel', '光环：其他友方 +1 攻', 'unit_aura_atk_3_2_3'),
  spell_team_buff_4: card('epic', 'Sonic 向量加速', '使所有友方节点获得 +2 攻击和 +1 生命。',
    '公共 JSON 热路径提速，省下的算力化作整支队伍的攻势。', '少搬一份数据，多留一份算力。', 'sonic-vector', 'Sonic JSON 加速', 'sonic', '全体友方 +2/+1', 'spell_team_buff_4'),
  unit_rush_big_5_5_3: card('epic', 'Netpoll 反应器', '突袭。入场：抽 1 张牌。',
    '就绪连接唤醒反应器，迅速出击的同时接回下一份任务。', '连接就绪，立刻响应。', 'netpoll-reactor', 'Netpoll I/O 多路复用', 'netpoll', '突袭 · 入场抽 1', 'unit_rush_big_5_5_3'),
  unit_onplay_buff_all_6_4_5: card('legendary', 'WaitGroup 协同门', '每个已在场的友方节点使本牌费用减少 1，最低 0。入场：其他友方节点 +1/+1 并获得突袭。', '所有前置任务到齐才开启协同门，集结后的队伍一同推进。', '人齐了，再往下走。', 'waitgroup-gate', 'WaitGroup 任务等待', 'waitgroup', '每个友方节点减 1 费 · 全队强化突袭', 'unit_onplay_buff_all_6_4_5'),
  unit_shield_taunt_3_2_3: card('rare', 'Service Mesh 边车', '嘲讽。护盾：抵挡下一次伤害。',
    '边车代理贴身承接入口治理，为业务节点拦下第一波冲击。', '业务往前走，治理在身旁。', 'mesh-sidecar', 'Service Mesh 流量治理', 'service-mesh', '嘲讽 · 护盾', 'unit_shield_taunt_3_2_3'),
  spell_give_shield_heal_2: card('rare', 'Singleflight 防击穿', '一个友方节点获得护盾，己方每个带护盾的节点为英雄提供 2 点可用性护甲，至少获得 2 点护甲。', '同键请求共用一次回源，既挡住重复冲击，也释放系统余量。', '同一道题，先让一个人去查。', 'singleflight-merge', 'Singleflight 回源合并', 'singleflight', '友方节点获盾 · 按护盾数获得护甲', 'spell_give_shield_heal_2'),
  unit_onplay_heal_4_3_4: card('epic', '主从双生塔', '入场：为己方英雄恢复 5 点可用性。',
    '变更日志连起主从双塔，副本分担读取，为阵地补回可用性。', '备库跟上了，切换才有底。', 'rds-replication', 'MySQL 主从复制', 'rds', '入场：英雄回 5 血', 'unit_onplay_heal_4_3_4'),
  unit_death_aoe_4_3_2: card('epic', '分片防爆盾', '嘲讽。宕机：对所有敌方节点造成 2 点伤害。',
    '分片防爆盾在前排吸收热点写入冲击，过载炸裂的泄压脉冲横扫敌阵。', '热点压来，举盾；过载炸裂，清场。', 'distributed-kv-shard', '分布式 KV', 'distributed-kv', '嘲讽 · 宕机敌方全场打 2', 'unit_death_aoe_4_3_2'),
  unit_tank_6_4_8: card('legendary', 'Mutex 互斥堡垒', '嘲讽。护盾：抵挡下一次伤害。',
    '互斥堡垒把共享状态锁在临界区内，来袭者只能逐一过关。', '一次一位，账才算得对。', 'mutex-fortress', 'Mutex 互斥锁', 'mutex', '嘲讽 · 护盾', 'unit_tank_6_4_8'),
  spell_bounce_1: card('rare', '摘流撤回', '将一个节点移回其拥有者手牌，费用变为基础费用 -1，最低为 0；其手牌已满则摧毁该节点。',
    '先摘流再撤回异常版本，整备后的节点轻装重返战场。', '先停新流量，再收旧连接。', 'rollback-loop', '优雅摘流与回滚', 'rollback', '移回手牌且费 -1（满则摧毁）', 'spell_bounce_1'),
  spell_freeze_dmg_2: card('rare', '熔断冰封', '对一个敌方节点造成 2 点伤害，若目标已被冻结则伤害翻倍；随后冻结至其下个回合结束。', '熔断器切断故障调用，让危险目标暂时冻结在隔离区。', '先隔离，等探测再恢复。', 'circuit-isolator', '服务熔断', 'circuit-breaker', '伤害 2 并冻结 · 碎冰双倍', 'spell_freeze_dmg_2'),
  spell_aoe_freeze_4: card('epic', 'Full GC STW', '对所有敌方节点造成 1 点伤害，并冻结至其下个回合结束。',
    'STW 阶段按下全场暂停键，敌方攻势随之凝固一瞬。', '暂停是瞬间，分配要常看。', 'gc-stopwatch', 'Go GC STW 阶段', 'gc', '敌方全场打 1 并冻结', 'spell_aoe_freeze_4'),
  spell_destroy_5: card('epic', 'Kill -9 强杀', '消灭一个敌方节点。',
    'SIGKILL 斩断进程生命，目标当即退出战场。', '来不及 defer 了。', 'sigkill-switch', 'SIGKILL 进程终止', 'sigkill', '消灭一个敌方节点', 'spell_destroy_5'),
  spell_big_burst_6: card('legendary', '泛化诊断重炮', '对一个角色造成 7 点伤害；若消灭目标节点，抽 2 张牌。',
    '运行时解析接口契约，诊断重炮锁定目标后带回处置线索。', '请求可以泛化，权限必须具体。', 'generic-cannon', '泛化 RPC 调用', 'generic-rpc', '打 7 · 消灭节点抽 2', 'spell_big_burst_6'),
  unit_rush_draw_2_2_1: card('rare', 'UDP 疾风信使', '突袭。宕机：抽 1 张牌。',
    '无连接信使疾冲前线，散落的报文残片留下下一步行动的线索。', '快发出去，也要接受丢失。', 'unit-rush-draw-2-2-1', 'UDP 报文', 'udp', '突袭 · 宕机抽 1', 'unit_rush_draw_2_2_1'),
  spell_spawn_three_4: card('epic', '弹性蜂群', '召唤 3 个 1/1 突袭节点。过载 1：下回合锁定 1 算力。',
    '按需唤起的短生命周期实例蜂拥补位，将扩容预算压向这一轮攻势。', '按需而来，状态要留下。', 'spell-spawn-three-4', 'Serverless 弹性', 'serverless', '招三个 1/1 突袭 · 过载 1', 'spell_spawn_three_4'),
  unit_onplay_energy_3_2_3: card('rare', 'DNS 领航员', '入场：本回合获得 1 点可用算力，上限保持不变。', '领航员绕开曲折解析路径，把省下的接入开销交给当前行动。', '先找对路，再发请求。', 'unit-onplay-energy-3-2-3', 'HTTP DNS', 'http-dns', '入场：本回合 +1 算力', 'unit_onplay_energy_3_2_3'),
  unit_aura_rush_5_3_5: card('epic', '四层铁闸', '嘲讽。在场时，其他友方节点 +1 攻击。',
    '四层铁闸在入口承接连接并分散负载，让后排持续释放火力。', '连接分散，负载才分散。', 'unit-aura-rush-5-3-5', '四层负载均衡', 'l4-lb', '嘲讽 · 光环友方 +1 攻', 'unit_aura_rush_5_3_5'),
  unit_taunt_heal_2_1_4: card('rare', '布隆哨盾', '嘲讽。入场：己方英雄获得 2 点可用性护甲。', '哨盾先筛掉集合之外的探路请求，为数据库守住宝贵余量。', '说不存在时，记得确认集合已更新。', 'unit-taunt-heal-2-1-4', '布隆过滤器', 'bloom-filter', '嘲讽 · 入场护甲 +2', 'unit_taunt_heal_2_1_4'),
  spell_shield_all_3: card('rare', '旁路护幕', '所有友方节点获得护盾，抵挡下一次伤害。',
    '旁路缓存接住重复读取，为整排节点展开抵御回源冲击的护幕。', '读走缓存，写守事实。', 'spell-shield-all-3', 'Cache Aside', 'cache-aside', '全体友方获得护盾', 'spell_shield_all_3'),
  unit_shield_draw_3_3_2: card('rare', 'CDN 边缘卫', '护盾。入场：抽 1 张牌。',
    '边缘卫就近递送内容，护住源站的同时把情报送到手中。', '离用户近一步，离源站远一程。', 'unit-shield-draw-3-3-2', 'CDN 边缘缓存', 'cdn', '护盾 · 入场抽 1', 'unit_shield_draw_3_3_2'),
  unit_taunt_death_heal_5_3_6: card('epic', '读写双闸', '嘲讽。宕机：己方英雄恢复 5 点可用性。',
    '读写双闸挡住冲突访问，倒下时释放等待者，让系统重新流转。', '读者并行，写者守序。', 'unit-taunt-death-heal-5-3-6', 'RWMutex 读写锁', 'rwmutex', '嘲讽 · 宕机英雄回 5', 'unit_taunt_death_heal_5_3_6'),
  unit_big_shield_7_5_7: card('legendary', '双活穹顶', '嘲讽。护盾。入场：己方英雄获得 4 点可用性护甲。', '双活穹顶跨故障域接住流量，护盾与接管节点共同稳住阵地。', '一处告警，异地接力。', 'unit-big-shield-7-5-7', '异地多活容灾', 'multi-active', '嘲讽 · 护盾 · 入场护甲 +4', 'unit_big_shield_7_5_7'),
  spell_dmg_draw_2_1: card('rare', 'WAF 截杀', '对一个角色造成 1 点伤害，抽 1 张牌。',
    '入口规则截住恶意请求，拦截记录顺势揭开下一条威胁线索。', '拦截有规则，鉴权有边界。', 'spell-dmg-draw-2-1', 'WAF 防火墙', 'waf', '对目标打 1 · 抽 1 张牌', 'spell_dmg_draw_2_1'),
  spell_aoe_heavy_5_4: card('epic', '降级清场', '所有敌方节点受到 4 点伤害。过载 1：下回合锁定 1 算力。',
    '关闭非核心负载清出整片战场，把紧张的资源留给主链路。', '收起非核心，守住主链路。', 'spell-aoe-heavy-5-4', '服务降级', 'degradation', '敌方全场打 4 · 过载 1', 'spell_aoe_heavy_5_4'),
  unit_onplay_freeze_3_2_4: card('rare', '行锁典狱官', '入场：冻结一个敌方节点至其下个回合结束；没有敌方节点时可直接入场。',
    '典狱官先锁住目标数据行，冲突写入只能原地等待。', '先拿到锁，再动这行数据。', 'unit-onplay-freeze-3-2-4', '悲观锁 / 行锁', 'pessimistic-lock', '入场：冻结一个敌方节点', 'unit_onplay_freeze_3_2_4'),
  unit_onplay_dmg_4_4_3: card('epic', '七层裁决门', '入场：所有敌方节点受到 1 点伤害。',
    '裁决门看清应用协议与路径，将来袭请求逐一分流处置。', '看清路径，再选后端。', 'unit-onplay-dmg-4-4-3', '七层负载均衡', 'l7-lb', '入场：敌方全场打 1', 'unit_onplay_dmg_4_4_3'),
  spell_debuff_draw_1: card('rare', '舱壁封锁', '冻结一个敌方节点至其下个回合结束，抽 1 张牌。',
    '舱壁关住失效依赖的连带冲击，为其他链路争取观察和反击的时间。', '一个依赖变慢，其他链路照常。', 'spell-debuff-draw-1', '资源隔离', 'resource-isolation', '冻结一个敌方节点 · 抽 1', 'spell_debuff_draw_1'),
  unit_onplay_buff_2_2_2: card('rare', '主干晶柱', '入场：一个友方节点 +1/+1；没有其他友方节点时可直接入场。',
    '晶柱按主键串起行数据，为友方节点铺出更稳更快的访问主干。', '数据依序，查询有路。', 'unit-onplay-buff-2-2-2', '聚簇索引', 'clustered-index', '入场：友方节点 +1/+1', 'unit_onplay_buff_2_2_2'),
  unit_draw_death_3_3_3: card('rare', '直达书吏', '入场：抽 1 张牌。', '所需列已齐备于索引之中，书吏免去回表，入场便递上情报。', '所需字段都在这里。', 'unit-draw-death-3-3-3', '覆盖索引', 'covering-index', '入场：抽 1 张牌', 'unit_draw_death_3_3_3'),
  spell_cas_buff_1: card('rare', 'CAS 校验斩', '使一个友方节点 +2 攻击并获得护盾。',
    '版本印记吻合才挥出校验斩，条件更新为这次出击护航。', '版本对得上，这次才生效。', 'spell-cas-buff-1', '乐观锁 CAS', 'optimistic-lock', '友方节点 +2/+0 并获护盾', 'spell_cas_buff_1'),
  unit_onplay_spawn_4_2_4: card('epic', '分片裂变体', '入场：召唤 1 个 2/2 突袭节点。',
    '数据按分片键散开，裂变出的新节点接过另一份战场负载。', '每一行都要知道归属。', 'unit-onplay-spawn-4-2-4', '水平分库分表', 'horizontal-sharding', '入场：招 2/2 突袭', 'unit_onplay_spawn_4_2_4'),
  spell_idempotent_3: card('rare', '幂等印记', '抽 2 张牌，己方英雄恢复 3 点可用性。',
    '同一业务键唤回已记录的结果，情报再次可取，系统免受重复损耗。', '请求再来，结果仍在。', 'spell-idempotent-3', '接口幂等', 'idempotency', '抽 2 张牌 · 英雄回 3', 'spell_idempotent_3'),
  unit_death_buff_4_3_4: card('epic', 'Saga 挽歌使', '宕机：所有存活友方节点 +1/+1。',
    '挽歌使退出时沿已完成的步骤施放补偿，让幸存队友重整战力。', '前路失败，沿途有补偿。', 'unit-death-buff-4-3-4', 'Saga 补偿事务', 'saga', '宕机：全体友方 +1/+1', 'unit_death_buff_4_3_4'),
  unit_mvcc_5_4_5: card('epic', 'MVCC 影分身', '护盾。入场：召唤 1 个 1/1 突袭节点。',
    '旧快照护住读者，新版本分身继续前行，两道身影各循自己的时间线。', '你读你的快照，我写我的版本。', 'unit-mvcc-5-4-5', 'MVCC 多版本快照', 'mvcc', '护盾 · 入场招 1/1 突袭', 'unit_mvcc_5_4_5'),
  spell_tcc_combo_5: card('legendary', 'TCC 三重奏', '所有敌方节点受到 2 点伤害，所有友方节点 +1/+1，己方英雄恢复 3 点可用性。',
    '预留锁定目标、确认推进战线、取消释放余量，三段协作稳住全局。', '先预留，再确认；失败就释放。', 'spell-tcc-combo-5', 'TCC 分布式事务', 'tcc-transaction', '敌方全场打 2 · 友方+1/+1 · 回3', 'spell_tcc_combo_5'),
  unit_replica_canary_3_2_4: card('rare', '双生灰度卫', '护盾。入场：己方英雄恢复 2 点可用性。',
    '副本先试锋芒，灰度验证后接替正本，受控切换护住在线阵地。', '版本先确认，流量再切换。', 'unit-replica-canary-3-2-4', '正副本灰度发布', 'replica-canary-publish', '护盾 · 入场回 2 可用性', 'unit_replica_canary_3_2_4'),
  unit_atomic_view_2_2_3: card('rare', '镜像快显核', '连击：若本回合已打出其他卡牌，抽 1 张牌。', '完整新快照就绪后瞬间切换读入口，一次读取即取得清晰情报。', '新视图就绪，再换读入口。', 'unit-atomic-view-2-2-3', 'atomic.Value 内存视图', 'in-memory-atomic-view', '连击：抽 1 张牌', 'unit_atomic_view_2_2_3'),
  unit_ledger_projector_4_3_5: card('epic', '铸铁记账官', '入场：抽 1 张牌。宕机：己方英雄恢复 3 点可用性。',
    '记账官入场直读投影递上情报，宕机后沿不可变账本重放恢复可用性。', '每次变动，都有来处。', 'unit-ledger-projector-4-3-5', '不可变账本 CQRS', 'immutable-ledger-cqrs', '入场抽 1 · 宕机回 3', 'unit_ledger_projector_4_3_5'),
  unit_spi_hook_3_3_3: card('rare', '外挂奇兵', '突袭。连击：若本回合已打出其他卡牌，本回合获得 1 点可用算力，上限保持不变。', '统一接口为扩展实现留出位置，后续指令沿已有契约快速接续。', '扩展各自实现，契约统一约束。', 'unit-spi-hook-3-3-3', 'SPI 插件扩展点', 'business-spi-extension', '突袭 · 连击本回合 +1 算力', 'unit_spi_hook_3_3_3'),
  unit_fsm_dispatcher_5_4_5: card('legendary', '状态机引擎', '入场：召唤 1 个 2/2 嘲讽节点，己方英雄恢复 2 点可用性；召唤受空位限制。', '状态机按合法转移推进任务，把可靠交付体送到前线。', '状态先持久化，任务随后执行。', 'unit-fsm-dispatcher-5-4-5', '有限状态机 FSM', 'unified-reward-fsm', '入场：招2/2嘲讽并回2', 'unit_fsm_dispatcher_5_4_5'),
  unit_dag_orchestrator_6_5_5: card('legendary', '星轨调度枢', '入场：所有敌方节点受到 2 点伤害，抽 1 张牌。', '依赖就绪的节点受限并行，共享超时预算清理战场并汇集结果。', '依赖清晰，预算明确。', 'unit-dag-orchestrator-6-5-5', 'DAG 并行编排', 'delivery-dag-engine', '入场：敌方全场打 2 抽 1', 'unit_dag_orchestrator_6_5_5'),
  spell_two_phase_freeze_2: card('rare', '资源冻结令', '对一个敌方节点造成 2 点伤害，已冻结目标受到双倍伤害；随后冻结目标；若消灭该节点，抽 1 张牌。', '冻结令先锁住预留资源，目标处置完成后以结算凭据补充情报。', '预留有期限，结算有凭据。', 'spell-two-phase-freeze-2', '两阶段预扣结算', 'two-phase-freeze-settle', '伤害 2 并冻结 · 碎冰双倍 · 消灭抽 1', 'spell_two_phase_freeze_2'),
  spell_delayed_draw_ticket_3: card('rare', '异步回执凭证', '抽 2 张牌，本回合获得 1 点可用算力，上限保持不变。', '回执与任务一起落库，工作进程随后完成处理并回写结果。', '先存回执，再查结果。', 'spell-delayed-draw-ticket-3', '异步凭证与延迟回调', 'delayed-lottery-voucher', '抽 2 张牌 · 获得 1 算力', 'spell_delayed_draw_ticket_3'),
  spell_fatigue_exit_2: card('rare', '滑动窗口退避', '将一个敌方节点移回其拥有者手牌，费用变为基础费用 -1，最低 0；手牌已满则摧毁。己方英雄恢复 3 点可用性。', '窗口统计限制重复请求，动态退避给拥塞的服务留出恢复时间。', '窗口有界，恢复有序。', 'spell-fatigue-exit-2', '频控与动态退避', 'frequency-cap-fatigue', '令敌节点退场 · 回 3', 'spell_fatigue_exit_2'),
  spell_reconcile_audit_4: card('legendary', '终局校准', '己方英雄获得 4 点可用性护甲，所有友方节点获得 +1/+1 和护盾。', '逐项核对双边事实并幂等回补，让整条战线恢复秩序与防护。', '差异可解释，修复可追溯。', 'spell-reconcile-audit-4', '跨系统对账回补', 'cross-system-reconciliation', '护甲 +4 · 全友方 +1/+1 和护盾', 'spell_reconcile_audit_4'),
};

// 数值与机制沿用引擎契约，旧插画路径保持稳定。
Object.assign(cards.unit_onplay_draw_2_1, {"name": "Kafka 消费组", "rulesText": "入场：抽 1 张牌。宕机：获得 1 点护甲。", "shortEffect": "入场抽 1 · 宕机护甲 1"});
Object.assign(cards.unit_onplay_buff_2_2_2, {"name": "聚簇索引", "rulesText": "入场：使一个友方节点 +1/+2，己方英雄获得 1 点护甲；没有其他友方节点时仅获得护甲。", "shortEffect": "入场友方 +1/+2 · 护甲 1"});
Object.assign(cards.unit_draw_death_3_3_3, {"name": "覆盖索引", "rulesText": "入场：抽 1 张牌。连击：本回合获得 1 点可用算力。", "shortEffect": "入场抽 1 · 连击算力 +1"});
Object.assign(cards.spell_team_buff_4, {"name": "Sonic 向量加速", "rulesText": "所有友方节点 +2/+1，本回合获得 1 点可用算力。", "shortEffect": "全队 +2/+1 · 算力 +1"});
Object.assign(cards.spell_big_burst_6, {"name": "泛化诊断重炮", "rulesText": "对一个角色造成 6 点伤害，已冻结节点受到双倍伤害。", "shortEffect": "伤害 6 · 冻结节点双倍"});
Object.assign(cards.unit_shield_draw_3_3_2, {"name": "CDN 边缘缓存", "rulesText": "护盾。入场：抽 1 张牌。", "shortEffect": "护盾 · 入场抽 1"});
Object.assign(cards.spell_idempotent_3, {"name": "幂等印记", "rulesText": "抽 2 张牌，己方英雄获得 4 点可用性护甲。", "shortEffect": "抽 2 · 护甲 4"});
Object.assign(cards.unit_onplay_energy_3_2_3, {"name": "HTTP DNS", "rulesText": "入场：本回合获得 1 点可用算力。", "shortEffect": "入场：本回合算力 +1"});
cards.spell_instant_rollback_2 = card("rare", "一键回滚", "一个敌方节点移回其手牌，手牌满则摧毁；己方英雄获得 4 点护甲。连击：抽 1 张牌。", "先切回稳定版本，保住核心可用性。", "先看证据，再行动。", "spell_instant_rollback_2", "一键回滚", "rollback", "敌方退场 · 护甲 4 · 连击抽 1", "spell_instant_rollback_2");
cards.spell_flamegraph_probe_2 = card("rare", "火焰图剖析", "对一个敌方角色造成 3 点伤害，抽 1 张牌；若消灭目标节点，本回合获得 1 点可用算力。", "定位热点后释放占用，把算力交回前线。", "先看证据，再行动。", "spell_flamegraph_probe_2", "火焰图剖析", "pprof-flamegraph", "打 3 · 抽 1 · 击杀算力 +1", "spell_flamegraph_probe_2");
cards.spell_shadow_loadtest_3 = card("rare", "影子压测", "召唤两个 1/1 突袭镜像试探节点，己方英雄获得 3 点护甲。", "镜像试探提前承压，核心链路保留余量。", "先看证据，再行动。", "spell_shadow_loadtest_3", "影子压测", "shadow-load-test", "召唤两个 1/1 突袭 · 护甲 3", "spell_shadow_loadtest_3");
cards.unit_race_detector_2_2_2 = card("rare", "竞态扫描哨", "入场：冻结一个敌方节点，获得 2 点护甲；敌方空场时仅获得护甲。", "并发暗雷提前截停，防线获得一次喘息。", "先看证据，再行动。", "unit_race_detector_2_2_2", "竞态扫描哨", "race-condition", "入场冻结 · 护甲 2", "unit_race_detector_2_2_2");
cards.enemy_lock_table_tx_4_2_6 = card("epic", "锁表长事务", "嘲讽。入场：冻结一个随机玩家节点。", "长事务占住入口，后续写入排成等待队列。", "长事务占住入口，全员排队等待！", "enemy_lock_table_tx_4_2_6", "锁表长事务", "long-tx-lock", "嘲讽 · 入场随机冻结", "enemy_lock_table_tx_4_2_6");

cards.token_shadow_1_1 = card('common', '镜像试探节点', '突袭。', '隔离的镜像流量提前探测压力，把生产容量留给核心链路。', '先在影子里试跑。', 'shadow-probe', '影子流量隔离', 'shadow-load-test', '突袭', 'unit_rush_1_1');

// 规则版本 1+ 的四张重做技术卡展示文案；旧规则 0 继续沿用 cards 基础字段。
cards.spell_idempotent_3.v1Copy = {
  base: {
    rulesText: '抽 2 张牌，己方英雄获得 2 点可用性护甲。本回合手打同名牌时，只有第一次产生基础负载。',
    shortEffect: '抽 2 · 护甲 2 · 同名免基础负载',
  },
  upgraded: {
    rulesText: '抽 2 张牌，己方英雄获得 2 点可用性护甲，并降低 2 点负载。本回合手打同名牌时，只有第一次产生基础负载。',
    shortEffect: '抽 2 · 护甲 2 · 负载 -2 · 同名免载',
    upgradeSummary: '额外降低 2 点负载',
  },
};
cards.spell_tcc_combo_5.v1Copy = {
  base: {
    rulesText: '对所有敌方节点造成 2 点伤害，建立一项待确认事务。回合结束时负载低于 10，全体友方 +1/+1；满载时取消强化，改为获得 3 点护甲。',
    shortEffect: '群伤 2 · 回合末事务确认',
  },
  upgraded: {
    rulesText: '对所有敌方节点造成 3 点伤害，建立一项待确认事务。回合结束时负载低于 10，全体友方 +2/+1；满载时取消强化，改为获得 3 点护甲。',
    shortEffect: '群伤 3 · 确认 +2/+1',
    upgradeSummary: '群伤 +1 · 确认强化 +2/+1',
  },
};
cards.spell_cas_buff_1.v1Copy = {
  base: {
    rulesText: '选择一个友方节点：其当前攻击等于卡面基础攻击时获得 +2 攻击和护盾，否则获得 +1 攻击并降低 2 点负载。',
    shortEffect: '等基攻 +2 获盾 · 否则 +1 降载 2',
  },
  upgraded: {
    rulesText: '选择一个友方节点：其当前攻击等于卡面基础攻击时获得 +2/+1 和护盾，否则获得 +1 攻击并降低 3 点负载。',
    shortEffect: '等基攻 +2/+1 获盾 · 否则 +1 降载 3',
    upgradeSummary: '校验成功生命 +1 · 失败降载 +1',
  },
};
cards.unit_fsm_dispatcher_5_4_5.v1Copy = {
  base: {
    rulesText: '入场处于待机。检测到己方手打牌结算后负载为 6～9 时进入就绪并获得护盾；就绪后首次检测到满载时降载 3 点并进入完成状态。',
    shortEffect: '高载获盾 · 满载降载 3',
  },
  upgraded: {
    rulesText: '入场处于待机。检测到己方手打牌结算后负载为 6～9 时进入就绪并获得护盾；就绪后首次检测到满载时降载 3 点、获得 2 点护甲并进入完成状态。',
    shortEffect: '高载获盾 · 满载降载 3 护甲 2',
    upgradeSummary: '生命 +1 · 完成时护甲 +2',
  },
};

// 规则版本 2+ 十二张专项机制升级展示文案（覆盖旧版纯属性升级）。
cards.unit_rush_draw_2_2_1.v2UpgradeCopy = {
  rulesText: '突袭。宕机：抽 1 张牌，并额外降低 2 点负载。',
  shortEffect: '突袭 · 宕机抽 1 降载 2',
  upgradeSummary: '宕机额外降低 2 点负载',
};
cards.unit_death_summon_4_3_3.v2UpgradeCopy = {
  rulesText: '宕机：召唤两个 2/2 突袭节点（受场上空位限制）。',
  shortEffect: '宕机：招两个 2/2 突袭',
  upgradeSummary: '宕机召唤两个 2/2 突袭节点',
};
cards.unit_hpa_autoscaler_3_2_3.v2UpgradeCopy = {
  rulesText: '嘲讽。入场：场上每有 1 个其他友方节点，自身获得 +1/+1；若至少有 1 个其他友方节点，额外召唤 1 个 1/1 突袭节点。',
  shortEffect: '嘲讽 · 依友方成长 · 满 1 友方再召 1/1',
  upgradeSummary: '额外召唤所需其他友方从 2 降至 1',
};
cards.unit_gc_reaper_5_4_4.v2UpgradeCopy = {
  rulesText: '突袭。本回合每有 1 个友方节点阵亡，本牌费用 -1（最低 1）。入场：按本回合阵亡友方数使自身各获 +1/+1 并对敌全体打 1；若已有至少 2 个友方阵亡，额外获得护盾。',
  shortEffect: '突袭 · 按阵亡减费爆发 · 满 2 阵亡获盾',
  upgradeSummary: '本回合阵亡至少 2 个友方时入场获得护盾',
};
cards.unit_shield_reflector_3_2_4.v2BaseCopy = {
  rulesText: '护盾。每当任意友方节点破盾时，对随机敌方角色造成 1 点伤害，己方英雄获得 1 点护甲。',
  shortEffect: '护盾 · 友方破盾随机打 1 并获 1 护甲',
};
cards.unit_shield_reflector_3_2_4.v2UpgradeCopy = {
  rulesText: '护盾。每当友方节点破盾时，获得 1 点护甲并对随机敌方角色造成 1 点伤害；每个己方回合首次触发时额外降低 2 点负载。',
  shortEffect: '护盾 · 友方破盾叠甲打 1 · 首触发降载 2',
  upgradeSummary: '己方回合首次破盾反击额外降低 2 点负载',
};
cards.unit_shield_draw_3_3_2.v2UpgradeCopy = {
  rulesText: '护盾。入场：抽 1 张牌；若此时处于高负载（6 至 9），获得嘲讽并增加 2 点生命。',
  shortEffect: '护盾 · 入场抽 1 · 高载嘲讽 +2 血',
  upgradeSummary: '入场抽牌后若处于高负载获得嘲讽与 +2 生命',
};
cards.unit_fortress_bastion_5_3_7.v2BaseCopy = {
  rulesText: '嘲讽。入场时，己方英雄获得 3 点护甲，随后对全体敌方节点造成当前护甲一半的伤害，向下取整，至少 1 点。',
  shortEffect: '嘲讽 · 护甲 +3 · 按一半护甲造成群伤',
};
cards.unit_fortress_bastion_5_3_7.v2UpgradeCopy = {
  rulesText: '嘲讽。入场：获得 4 点护甲，随后对所有敌方节点造成等同护甲值一半（向上取整，至少 2 点）的伤害。',
  shortEffect: '嘲讽 · 护甲 4 · 护甲半数向上取整群伤',
  upgradeSummary: '护甲群伤改为向上取整且保底 2 点',
};
cards.unit_onplay_heal_4_3_4.v2BaseCopy = {
  rulesText: '入场：己方英雄恢复 3 点可用性。',
  shortEffect: '入场回 3',
};
cards.unit_taunt_death_heal_5_3_6.v2BaseCopy = {
  rulesText: '嘲讽。宕机：己方英雄恢复 3 点可用性。',
  shortEffect: '嘲讽 · 宕机回 3',
};
cards.spell_give_shield_heal_2.v2BaseCopy = {
  rulesText: '使一个友方节点获得护盾，随后每个带护盾的友方节点提供 1 点护甲（至少 2 点）。',
  shortEffect: '给友方护盾 · 按护盾数叠甲',
};
cards.unit_taunt_heal_2_1_4.v2BaseCopy = {
  rulesText: '嘲讽。入场：己方英雄获得 1 点可用性护甲。',
  shortEffect: '嘲讽 · 入场护甲 +1',
};
cards.spell_reconcile_audit_4.v2BaseCopy = {
  rulesText: '己方英雄获得 2 点可用性护甲，所有友方节点获得 +1/+1 和护盾。',
  shortEffect: '护甲 +2 · 全友方 +1/+1 和护盾',
};
cards.unit_big_shield_7_5_7.v2BaseCopy = {
  rulesText: '嘲讽，护盾。入场：己方英雄获得 2 点可用性护甲。',
  shortEffect: '嘲讽 · 护盾 · 入场护甲 +2',
};
cards.unit_replica_canary_3_2_4.v2BaseCopy = {
  rulesText: '护盾。入场：己方英雄恢复 1 点可用性。',
  shortEffect: '护盾 · 入场回 1',
};
cards.unit_frost_sentinel_2_2_3.v2UpgradeCopy = {
  rulesText: '入场：冻结攻击最高的未冻结敌方节点。每当敌方节点被冻结时，获得 2 点护甲并使自身获得 +1/+1。',
  shortEffect: '入场冻最高攻 · 敌冻叠甲 +1/+1',
  upgradeSummary: '新增入场冻结攻击最高的未冻结敌方节点',
};
cards.unit_script_runner_3_2_3.v2UpgradeCopy = {
  rulesText: '入场：按本回合已施放指令数（1 至 7 次）对随机敌方角色造成 2 点伤害。',
  shortEffect: '入场按指令数连锁打 2（至多 7 次）',
  upgradeSummary: '连锁命中上限由 5 提高至 7',
};
cards.spell_canary_fanout_2.v2UpgradeCopy = {
  rulesText: '全体友方节点获得 +1/+1；若场上至少有 2 个友方节点，抽 1 张牌并回复 1 点算力。',
  shortEffect: '全队 +1/+1 · 满 2 友方抽 1 回 1 算力',
  upgradeSummary: '额外抽牌回能所需友方从 3 降至 2',
};
cards.spell_armor_slam_2.v2UpgradeCopy = {
  rulesText: '获得 3 点护甲，随后对一个敌方角色造成等同当前护甲值的伤害（至少 2 点）；若击杀目标节点，降低 3 点负载。',
  shortEffect: '护甲 3 · 按护甲打击 · 击杀降载 3',
  upgradeSummary: '护甲 +1 · 击杀目标降低 3 点负载',
};
cards.spell_cryo_shatter_4.v2UpgradeCopy = {
  rulesText: '对所有已冻结敌方节点造成 5 点伤害并各回复 1 点算力，冻结其余敌方节点；每命中 1 个原本冻结的目标额外降低 1 点负载（本次最多降低 3 点）。',
  shortEffect: '碎冰打 5 回能 · 其余冻结 · 命中降载',
  upgradeSummary: '每命中 1 个原冻结目标额外降载 1（至多 3）',
};
