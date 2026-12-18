import type { RelicPresentation } from '../types';

export const relics: Record<string, RelicPresentation> = {
  relic_class_concurrency: {
    name: '协程调度核', rulesText: '每场战斗己方首次使用英雄技能费用为 0。',
    v2RulesText: '每场首次使用英雄技能费用为 0；每回合打出第 2、3 张牌各获 1 点算力，第 2 张使随机友方 +1 攻击，第 3 张若牌库至少剩 3 张则抽 1 张牌。',
    analogy: '核心提前准备调度资源，让首个任务即刻启程。', iconKey: 'class-concurrency', knowledgeId: 'gmp',
  },
  relic_class_resilience: {
    name: '容灾护甲盾', rulesText: '每场战斗开始时获得 1 点可用性护甲。每个回合己方首个护盾被击碎时，英雄获得 1 点可用性护甲。',
    v2RulesText: '每个回合己方首个护盾被击碎时，英雄获得 1 点可用性护甲。',
    analogy: '隔离层吸收冲击后，冗余预算继续守住主链路。', iconKey: 'class-resilience', knowledgeId: 'resource-isolation',
  },
  relic_class_ops: {
    name: '全链路探针', rulesText: '每场战斗己方首个运维指令结算后获得 1 点算力。己方对冻结节点造成的伤害 +1。',
    v2RulesText: '每回合第 1、3 张运维指令结算后各获 1 点算力，第 3 张额外对敌方英雄造成 2 点伤害（牌库至少剩 3 张时抽 1 张牌）；对冻结节点伤害 +2。',
    analogy: '探针追踪故障现场，为后续精准处置补充线索。', iconKey: 'class-ops', knowledgeId: 'tracing',
  },
  relic_spell_discount: {
    name: 'IDL 蓝图印', rulesText: '己方运维指令费用 -1，最低为 0。',
    analogy: '蓝图印将接口契约铸成调用代码，施放指令因而少耗一分算力。', iconKey: 'idl-blueprint', knowledgeId: 'idl',
  },
  relic_extra_draw: {
    name: 'LogID 溯源镜', rulesText: '己方前两个回合开始时，常规抽牌后若牌库至少剩 3 张且手牌有空位，额外抽 1 张牌。',
    analogy: '同一请求的沿途记录汇入溯源镜，帮助你在开局找到行动线索。', iconKey: 'logid-chain', knowledgeId: 'logid',
  },
  relic_start_energy: {
    name: '暖机蓄能池', rulesText: '每场战斗己方首回合的算力上限与可用算力均为 2。',
    analogy: '就绪实例提前蓄在池中，开战便能释放预热好的资源。', iconKey: 'warm-reservoir', knowledgeId: 'warm-pool',
  },
  relic_unit_hp_plus_1: {
    name: 'pprof 探针匣', rulesText: '己方召唤的所有节点获得 +1 生命。',
    analogy: '探针匣揭开内存消耗的去向，为每个节点找回一份生存余量。', iconKey: 'pprof-heap', knowledgeId: 'pprof',
  },
  relic_hero_power_1: {
    name: '协程复用轮', rulesText: '己方英雄技能费用变为 1 算力。',
    analogy: '工作池转动复用轮，让反复派出的任务少付一份准备成本。',
    iconKey: 'worker-pool', knowledgeId: 'pool-reuse',
  },
  relic_first_unit_shield: {
    name: '染色护符', rulesText: '己方每回合从手牌打出的首个节点获得护盾；效果召唤的节点不占用此次机会。',
    analogy: '染色护符将首个部署节点引入受控泳道，为它罩上验证期间的保护。', iconKey: 'lane-prism', knowledgeId: 'lane',
  },
  relic_spell_damage_plus_1: {
    name: 'Sonic 加速核', rulesText: '己方运维指令的每次伤害 +1；群体伤害对每个敌方节点均生效。',
    analogy: '加速核专攻公共序列化热路径，让每次指令都释放更集中的火力。', iconKey: 'sonic-jit', knowledgeId: 'sonic',
  },
  relic_cheat_death: {
    name: '双活方舟', rulesText: '每场战斗己方英雄首次受到致命伤害时保留 1 点可用性，并召唤 2 个 2/2 嘲讽节点；召唤受场上空位限制。',
    analogy: '主阵地濒临失守时，异地方舟接过流量并派出灾备护卫。', iconKey: 'dual-datacenter', knowledgeId: 'multi-active',
  },
  relic_rush_atk_plus_1: { name: 'DBProxy 导引仪', rulesText: '己方召唤时自带突袭的节点获得 +1 攻击。',
    analogy: '导引仪选出数据库访问路径，让突击节点把力量集中在有效目标上。', iconKey: 'relic-rush-atk-plus-1', knowledgeId: 'dbproxy' },
  relic_taunt_hp_plus_2: { name: '租约铁印', rulesText: '己方召唤时自带嘲讽的节点获得 +2 生命。',
    analogy: '铁印刻下有期限的持有权，让守门节点在租约期间稳住防线。', iconKey: 'relic-taunt-hp-plus-2', knowledgeId: 'distributed-lock' },
  relic_battle_start_draw: { name: '倒排星图', rulesText: '每场战斗开始时额外抽 1 张牌。',
    analogy: '沿词项直达候选文档，倒排星图让开战前的情报先到一步。', iconKey: 'relic-battle-start-draw', knowledgeId: 'elasticsearch' },
  relic_overload_immune: { name: '削峰缓冲阀', rulesText: '己方打出卡牌时免除该牌造成的全部过载。',
    analogy: '异步队列接住瞬时洪流，缓冲阀卸去爆发留给下一轮的压力。', iconKey: 'relic-overload-immune', knowledgeId: 'load-shedding' },
  relic_death_heal: { name: '追平天平', rulesText: '每个己方节点宕机时，己方英雄恢复 1 点可用性。',
    analogy: '每次故障留下的差异进入补偿流程，天平逐点追平可用性。', iconKey: 'relic-death-heal', knowledgeId: 'eventual-consistency' },
  relic_end_turn_buff: { name: '异构魔方', rulesText: '己方回合结束时，随机 1 个存活友方节点获得 +1/+1。',
    analogy: '魔方转向适合当前查询的存储切面，让一个节点获得更合手的力量。', iconKey: 'relic-end-turn-buff', knowledgeId: 'data-heterogeneity' },
  relic_swarm_elastic_core: {
    name: '弹性扩缩引擎', rulesText: '每回合第 3 个上场的友方节点获得突袭和 +1/+1。',
    analogy: '扩容到达阈值，新副本立即接管流量。', iconKey: 'swarm-elastic-core', knowledgeId: 'k8s-replica',
  },
  relic_reclaim_capacitor: {
    name: '摘流电容', rulesText: '每回合首个友方节点阵亡时，抽 1 张牌并获得 1 点算力。',
    analogy: '任务响应取消信号后释放资源，给下一次调用腾出空间。', iconKey: 'reclaim-capacitor', knowledgeId: 'context',
  },
  relic_shield_prism_array: {
    name: '护盾棱镜阵列', rulesText: '每当友方节点破盾时，己方英雄恢复 2 点可用性，随机友方节点获得 +1 攻击。',
    v2RulesText: '每回合己方首次有友方节点破盾时，己方英雄恢复 1 点可用性，随机友方节点获得 +1 攻击。',
    analogy: '代理隔离故障实例，健康节点接手分流。', iconKey: 'shield-prism-array', knowledgeId: 'service-mesh',
  },
  relic_armor_forge_coil: {
    name: '重甲蓄能线圈', rulesText: '己方回合结束时，若护甲至少为 4 点，对随机敌方角色造成 3 点伤害。',
    analogy: '多活站点保有充足冗余，才有余力应对突发流量。', iconKey: 'armor-forge-coil', knowledgeId: 'multi-active',
  },
  relic_cryo_resonance_lens: {
    name: '冻锁共振棱镜', rulesText: '每当敌方节点被冻结时，对其造成 2 点穿透护盾的伤害。',
    analogy: '棱镜照出循环等待的节点，沿锁链直击冲突处。', iconKey: 'cryo-resonance-lens', knowledgeId: 'deadlock',
  },
  relic_script_macro_engine: {
    name: '流水线宏引擎', rulesText: '每回合打出第 3 张指令时，抽 1 张牌并获得 1 点算力。',
    analogy: '链路记录串起连续调用，为下一步调度提供依据。', iconKey: 'script-macro-engine', knowledgeId: 'tracing',
  },
  relic_cdc_sync_heal: {
    name: '双库同步信标', rulesText: '己方每回合开始时，己方英雄恢复 1 点可用性，最高恢复至上限。',
    analogy: '写库变更沿日志增量传入独立读库，同步信标每轮点亮一格恢复进度。', iconKey: 'relic-cdc-sync-heal', knowledgeId: 'bc-db-isolation-cdc',
  },
  relic_ab_experiment_discount: {
    name: '分流棱镜', rulesText: '每场战斗抽完起始手牌后，其中当前费用最高的首张牌本场费用 -1，最低 0。',
    analogy: '棱镜按稳定身份折出实验分组，在开局手牌中选定一条省力路径。', iconKey: 'relic-ab-experiment-discount', knowledgeId: 'ab-experiment-4c-4b',
  },
  relic_dynamic_pacing_atk: {
    name: '反馈节拍器', rulesText: '己方每回合开始时，场上首个友方节点获得 +1 攻击；空场时跳过。',
    analogy: '负载反馈调节下一周期的速率，节拍器每轮为前线节点加一分攻势。', iconKey: 'relic-dynamic-pacing-atk', knowledgeId: 'feedback-loop-pacing',
  },
  relic_bff_hydration_shield: {
    name: '聚合护卫舱', rulesText: '每场战斗开始时，召唤 1 个 2/2 嘲讽节点，受 5 格场上上限限制。',
    analogy: '聚合舱在统一超时内收齐必需结果，裁剪可选分支并送出入口护卫。', iconKey: 'relic-bff-hydration-shield', knowledgeId: 'bff-aggregation-hydration',
  },
  relic_gc_collector: {
    name: '垃圾回收器',
    rulesText: '己方每累计 3 个节点阵亡，将本场最近阵亡的非衍生友方节点复制到手牌，本场费用降为 0（每场最多 2 次；手牌满则消耗机会且无疲劳）。',
    analogy: '周期性回收已释放对象，把关键服务实例零成本重新投入前线。',
    iconKey: 'relic-gc-collector',
    knowledgeId: 'gc',
  },
  relic_event_sourcing: {
    name: '事件溯源',
    rulesText: '己方每回合打出第 3 张运维指令后，重放当回合第 1 张符合条件的指令（每回合 1 次；免算力与负载，原目标失效则跳过，排除牺牲、回手、事务与持续规则类指令）。',
    analogy: '把关键变更写入追加日志，达成节点条件时直接按事件流回放状态。',
    iconKey: 'relic-event-sourcing',
    knowledgeId: 'immutable-ledger-cqrs',
  },
  relic_occ_amplifier: {
    name: '乐观并发控制',
    rulesText: '同一友方节点在同一己方回合内，第 2 次受到来自不同卡牌的正向攻血强化时，重复本次强化的攻血数值部分（每回合 1 次；不含光环与护盾）。',
    analogy: '版本核对通过后顺势叠加更新，把连续协同的增益放大到峰值。',
    iconKey: 'relic-occ-amplifier',
    knowledgeId: 'optimistic-lock',
  },
  relic_active_active_cluster: {
    name: '双活集群',
    rulesText: '每场首次有基础费用至少 3 的非衍生友方节点阵亡时，在本批亡语结算后召唤其基础形态副本，保留升级并将生命设为 1（每场 1 次；满场则消耗机会）。',
    analogy: '主集群实例失效瞬间由备用站点拉起热备副本，接住关键防线。',
    iconKey: 'relic-active-active-cluster',
    knowledgeId: 'multi-active',
  },
  relic_overload_scheduler: {
    name: '过载调度器',
    rulesText: '己方每回合第 1 张算力不足且缺口为 1 至 2 的牌允许透支打出，下回合锁定等量独立算力，本次额外增加 2 点负载（每回合 1 次）。',
    analogy: '紧急时刻预支下个周期的调度配额，换取当回合破局窗口。',
    iconKey: 'relic-overload-scheduler',
    knowledgeId: 'concurrency-budget',
  },
  relic_hot_cold_migration: {
    name: '冷热迁移协议',
    rulesText: '己方每回合首次手打牌使负载从低于 6 升至 6 至 9 时，冻结攻击最高的未冻结敌方节点；若无合法目标则获得 2 点护甲（每回合 1 次）。',
    analogy: '压力跨入热区瞬间隔离热点并降频冷迁，稳住系统波动。',
    iconKey: 'relic-hot-cold-migration',
    knowledgeId: 'hot-data',
  },
  relic_loadout_recycle: {
    name: '优雅停机阀',
    rulesText: '每个己方回合首次有友方节点阵亡或被回收时，系统负载 −1、获得 1 点算力、召唤 1 个 1/1 突袭协程（场满改为对敌方英雄造成 2 点伤害），并使首个存活友方节点 +1 攻击。',
    analogy: '实例下线时立即摘除流量并回收句柄，顺势释放整条调度链路的背压。',
    iconKey: 'reclaim-capacitor',
    knowledgeId: 'context',
  },
  relic_loadout_counter: {
    name: '回压反制栅',
    rulesText: '每回合首次因伤害失去护甲时，对敌方英雄造成 1 点伤害。',
    analogy: '冗余防线吃下冲击的瞬间同步触发限流反压，让流量源头付出代价。',
    iconKey: 'armor-forge-coil',
    knowledgeId: 'circuit-breaker',
  },
  relic_loadout_script: {
    name: '零开销编排器',
    rulesText: '每回合首次打出原始费用至少 1、实际费用为 0 的指令时，抽 1 张牌（牌库至少剩 3 张且手牌有空位），获得 1 点算力并对敌方英雄造成 2 点伤害。',
    analogy: '将常用排障脚本编译为流水线模板，免去重复开销后即可无缝切入下一阶段。',
    iconKey: 'script-macro-engine',
    knowledgeId: 'tracing',
  },
};
