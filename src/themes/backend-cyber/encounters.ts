import type { EncounterPresentation } from '../types';

export const encounters: Record<string, EncounterPresentation> = {
  enc_1_script: {
    name: '联调脏数据脚本', stageLabel: '接入边界战', subtitle: '霓虹网关前，失控脚本正批量投递异常输入。',
    avatarPath: '/assets/themes/backend-cyber/boss-dirty-script.webp',
    heroPowerName: '脏数据注入', heroPowerDesc: '每 2 个敌方回合可使用一次：召唤 1 个 1/1 脏请求包。',
    introQuote: '字段随便填，反正是联调？',
    skillQuote: '脏请求还会继续涌入！',
    postBattleQuiz: {"question": "外部请求含未知字段和超大数组，最先在哪处理？", "options": [{"id": "a", "text": "在入口限制体积并完成严格解析"}, {"id": "b", "text": "先写入数据库再清洗"}, {"id": "c", "text": "把所有错误改成成功"}], "correctOptionId": "a", "explanation": "入口先校验结构、范围和权限，再把可信模型交给内部代码。", "knowledgeId": "dirty-request"},
    postBattleInsight: {
      title: '联调与预发布环境隔离',
      summary: '测试环境的路由、数据与副作用需要一起隔离。',
      keyPoints: ['入口校验先拦住非法结构与越界值。', '流量标记需沿 RPC 与消息链路按约定传递。', '使用专用测试数据，确认依赖和写入的目标环境。'],
      knowledgeId: 'environment',
    },
  },
  enc_2_leak: {
    name: '灰度协程泄漏怪', stageLabel: '基础并发战', subtitle: '废弃协程化作电缆触手，悄悄占满机架。',
    avatarPath: '/assets/themes/backend-cyber/boss-goroutine-leak-v2.webp',
    heroPowerName: '无限等待', heroPowerDesc: '每个敌方回合可使用一次：召唤 1 个 1/1 脏请求包。',
    introQuote: '只要一直等，任务就还活着。',
    skillQuote: '这些等待永远不会结束！',
    postBattleQuiz: {"question": "请求已超时，协程数仍持续上涨，优先检查什么？", "options": [{"id": "b", "text": "只把通道缓冲扩大十倍"}, {"id": "c", "text": "继续增加后台协程"}, {"id": "a", "text": "所有阻塞收发是否响应取消"}], "correctOptionId": "a", "explanation": "Context需要沿阻塞点主动传播，结合堆栈确认协程实际退出。", "knowledgeId": "goroutine-leak"},
    postBattleInsight: {
      title: 'Go 中为什么不能只管 go func() 不管退出条件',
      summary: '每个后台任务都要有退出路径、资源预算和明确的错误归属。',
      keyPoints: ['Context 取消需要阻塞操作主动响应。', '通道收发要考虑对端提前退出。', '用协程数趋势与堆栈核实任务是否回收。'],
      knowledgeId: 'goroutine-leak',
    },
  },
  enc_3_slow_query: {
    name: '全表扫描巨兽', stageLabel: '查询优化战', subtitle: '数据库深处，扫描光束扫过每一行数据。',
    avatarPath: '/assets/themes/backend-cyber/boss-slow-query-v2.webp',
    heroPowerName: '积压增幅', heroPowerDesc: '每 2 个敌方回合可使用一次：所有敌方节点获得 +1 攻击和 +1 生命。',
    introQuote: '索引？我喜欢每一行都看一遍。',
    skillQuote: '整片数据都要一起扫描！',
    postBattleQuiz: {"question": "少量结果却扫描海量行，最有价值的第一步是什么？", "options": [{"id": "c", "text": "给查询增加更多返回列"}, {"id": "a", "text": "核对执行计划与过滤排序索引"}, {"id": "b", "text": "先把连接数无限调大"}], "correctOptionId": "a", "explanation": "先区分扫描、锁等待与连接排队，再根据执行计划调整索引和查询。", "knowledgeId": "slow-query"},
    postBattleInsight: {
      title: '索引失效、锁竞争与超时控制', summary: '把执行计划、锁等待和连接池排队放到同一条时间线上。',
      keyPoints: ['索引是否合适需要执行计划与数据分布支持。', '缩小事务范围，避免持锁等待外部服务。', '使用支持 Context 的查询，把截止时间传到数据库调用。'],
      knowledgeId: 'slow-query',
    },
  },
  enc_4_avalanche: {
    name: '热 Key 缓存雪崩潮', stageLabel: '缓存雪崩精英压测', subtitle: '冷却管道崩裂，回源请求顺着机房走廊奔涌。',
    avatarPath: '/assets/themes/backend-cyber/boss-cache-avalanche-v2.webp',
    heroPowerName: '回源冲击', heroPowerDesc: '每 2 个敌方回合可使用一次：对己方英雄和随机 1 个己方节点各造成 1 点伤害；己方无节点时只伤害英雄。',
    introQuote: '缓存同一秒过期，数据库一起加班。',
    skillQuote: '回源请求已经堵满了！',
    postBattleQuiz: {"question": "很多键同一时刻失效造成回源洪流，如何组合保护？", "options": [{"id": "a", "text": "过期抖动配合回源并发预算"}, {"id": "b", "text": "只扩大单个热键的体积"}, {"id": "c", "text": "让每层服务立即无限重试"}], "correctOptionId": "a", "explanation": "抖动分散到期，限流约束缓存整体故障；单热键击穿还需同键合并。", "knowledgeId": "cache-failures"},
    postBattleInsight: {
      title: '30 秒分清缓存穿透、击穿与雪崩', summary: '先判断不存在数据、单热键失效或大面积失效，再选择对应保护。',
      keyPoints: ['穿透：不存在的数据反复回源，考虑校验与短期空值缓存。', '击穿：热点键失效，同键合并回源并限制并发。', '雪崩：大量失效或服务故障，配合过期抖动、限流与服务降级。'],
      knowledgeId: 'cache-failures',
    },
  },
  enc_5_spike: {
    name: '十倍流量洪峰', stageLabel: '第十层关底 · 终极洪峰', subtitle: '零点倒计时归零，机房穹顶亮起红色告警。',
    avatarPath: '/assets/themes/backend-cyber/boss-traffic-spike.webp',
    heroPowerName: '洪峰入场', heroPowerDesc: '每个敌方回合可使用一次：一阶段召唤 1 个 1/1 脏请求包。',
    phaseTwoTitle: '洪峰加倍', phaseTwoQuote: '流量翻倍，防线全开！',
    phaseTwoDesc: '基础阈值为 19。转阶段时立即召唤 1 个 3/2 突袭洪峰脉冲包，对己方英雄造成 2 点伤害。此后每次技能重复此效果。',
    introQuote: '倒计时结束，容量考试开始。',
    skillQuote: '洪峰才刚刚开始！',
    postBattleQuiz: {"question": "零点洪峰高于预估且下游变慢，优先采用哪套策略？", "options": [{"id": "a", "text": "入口限流、有界排队、熔断与预热"}, {"id": "b", "text": "每次失败立刻无界重试"}, {"id": "c", "text": "等内存耗尽后再扩容"}], "correctOptionId": "a", "explanation": "按总预算限制接入和积压，隔离慢依赖并逐步恢复，避免重试放大。", "knowledgeId": "traffic-spike"},
    postBattleInsight: {
      title: '高并发下的限流、熔断、降级与多活防线', summary: '治理规则需要互相配合，恢复过程也要控制流量。',
      keyPoints: ['限流守住容量，熔断隔离失败依赖。', '降级提供业务允许的简化结果，保持权限与数据约束。', '多活依赖数据策略、备用容量与定期切换演练。'],
      knowledgeId: 'high-availability',
    },
  },
  enc_elite_deadlock: {
  "name": "精英压测 · 死锁纠缠体",
  "stageLabel": "第 5 层 · 并发死锁",
  "subtitle": "循环等待已锁住服务入口。",
  "avatarPath": "/assets/themes/backend-cyber/boss-deadlock-v2.webp",
  "heroPowerName": "锁链缠绕",
  "heroPowerDesc": "每 2 个敌方回合可使用一次：冻结随机 1 个己方节点至其下个回合结束，并对己方英雄造成 2 点伤害；无节点时仍造成 2 点伤害。",
  "introQuote": "你等我，我也在等你。",
  "skillQuote": "这次谁也别想先走！",
  postBattleQuiz: {"question": "两条路径按相反顺序持有两把锁，如何消除等待环？", "options": [{"id": "b", "text": "为每次等待再启动一个协程"}, {"id": "c", "text": "持锁期间调用更多远端接口"}, {"id": "a", "text": "统一加锁顺序并缩短临界区"}], "correctOptionId": "a", "explanation": "统一锁顺序消除循环等待，事务死锁发生后回滚并在预算内重试。", "knowledgeId": "deadlock"},
    postBattleInsight: {
    "title": "死锁纠缠体事故复盘",
    "summary": "循环等待已锁住服务入口。",
    "keyPoints": [
      "统一获取多个锁的顺序。",
      "缩短临界区，避免持锁等待网络。",
      "事务死锁重试需有次数和总时间预算。"
    ],
    "knowledgeId": "deadlock"
  }
},
  enc_elite_split_brain: {
  "name": "脑裂双主核",
  "stageLabel": "脑裂精英压测",
  "subtitle": "两颗核心同时宣称拥有写入主权。",
  "avatarPath": "/assets/themes/backend-cyber/boss-partition-v2.webp",
  "heroPowerName": "双主争夺",
  "heroPowerDesc": "每 2 个敌方回合可使用一次：召唤 1 个 2/2 嘲讽节点，并为敌方英雄恢复 2 点可用性；召唤受场上空位限制。",
  "introQuote": "这份数据，应该听谁的？",
  "skillQuote": "两颗主核都在下命令！",
  postBattleQuiz: {"question": "旧主租约已失效但仍继续写入，哪一层必须拒绝它？", "options": [{"id": "c", "text": "仅延长旧主租约"}, {"id": "a", "text": "存储按单调纪元校验写入"}, {"id": "b", "text": "只在页面显示新主地址"}], "correctOptionId": "a", "explanation": "仲裁决定主权，存储条件写校验隔离令牌，阻止暂停后恢复的旧主。", "knowledgeId": "split-brain"},
    postBattleInsight: {
    "title": "脑裂双主核事故复盘",
    "summary": "两颗核心同时宣称拥有写入主权。",
    "keyPoints": [
      "仲裁决定写入主权。",
      "隔离令牌拒绝旧持有者继续写入。",
      "恢复后核对分叉数据并记录冲突处置。"
    ],
    "knowledgeId": "split-brain"
  }
},
};

encounters.enc_elite_race = { ...encounters.enc_2_leak, name: '竞态暗雷', stageLabel: '精英压测', introQuote: '偶发一次，也值得检查。', postBattleQuiz: { ...encounters.enc_2_leak.postBattleQuiz, knowledgeId: 'race-condition' }, postBattleInsight: { ...encounters.enc_2_leak.postBattleInsight, title: '竞态暗雷处置复盘', knowledgeId: 'race-condition' } };

encounters.enc_boss_deadlock = { ...encounters.enc_elite_deadlock, name: '死锁监牢',
  phaseTwoTitle: '碎冰锁链', phaseTwoQuote: '最后一环，封死出口！',
  phaseTwoDesc: '基础阈值为 17。立即冻结攻击最高的未冻结己方节点，无目标则对己方英雄造成 2 点伤害。敌方获得 3 点护甲。此后每个敌方回合可随机冻结 1 个未冻结己方节点并对己方英雄造成 2 点伤害，无目标时再造成 2 点碎冰伤害。',
  stageLabel: '第十层关底', introQuote: '每个人都拿着别人需要的钥匙。', postBattleQuiz: { ...encounters.enc_elite_deadlock.postBattleQuiz, knowledgeId: 'deadlock' }, postBattleInsight: { ...encounters.enc_elite_deadlock.postBattleInsight, title: '死锁监牢处置复盘', knowledgeId: 'deadlock' } };

encounters.enc_elite_lock_table = { ...encounters.enc_elite_deadlock, name: '锁表长事务', stageLabel: '精英压测', introQuote: '事务还开着，队伍已经排远了。', postBattleQuiz: { ...encounters.enc_elite_deadlock.postBattleQuiz, knowledgeId: 'long-tx-lock' }, postBattleInsight: { ...encounters.enc_elite_deadlock.postBattleInsight, title: '锁表长事务处置复盘', knowledgeId: 'long-tx-lock' } };

encounters.enc_boss_partition = { ...encounters.enc_elite_split_brain, name: '分区脑裂双魂',
  phaseTwoTitle: '双魂裂变', phaseTwoQuote: '这一刻，我们都是主宰！',
  phaseTwoDesc: '基础阈值为 18。立即复制攻击最高的敌方节点。敌方满场则全体节点 +1/+1，空场则召唤 2 个 2/2 嘲讽节点。此后每 2 个敌方回合可召唤 1 个 2/2 嘲讽节点，再使敌方全体节点 +1/+1，敌方英雄恢复 2 点可用性。',
  stageLabel: '第十层关底', introQuote: '两份主权，等一份仲裁。', postBattleQuiz: { ...encounters.enc_elite_split_brain.postBattleQuiz, knowledgeId: 'split-brain' }, postBattleInsight: { ...encounters.enc_elite_split_brain.postBattleInsight, title: '分区脑裂双魂处置复盘', knowledgeId: 'split-brain' } };

encounters.enc_incident_entry = { ...encounters.enc_1_script, name: '灰度异常脚本', stageLabel: '灰度接入战', introQuote: '这次变更，指标同意了吗？', postBattleQuiz: { ...encounters.enc_1_script.postBattleQuiz, knowledgeId: 'deployment' }, postBattleInsight: { ...encounters.enc_1_script.postBattleInsight, title: '灰度异常脚本处置复盘', knowledgeId: 'deployment' } };

encounters.enc_incident_pressure = { ...encounters.enc_4_avalanche, name: '上线风暴', stageLabel: '精英压测', introQuote: '先止血，后找根因。', postBattleQuiz: { ...encounters.enc_4_avalanche.postBattleQuiz, knowledgeId: 'golden-five-min-sop' }, postBattleInsight: { ...encounters.enc_4_avalanche.postBattleInsight, title: '上线风暴处置复盘', knowledgeId: 'golden-five-min-sop' } };

encounters.enc_5_spike.name = '十倍流量洪峰';

encounters.enc_surge_entry = { ...encounters.enc_3_slow_query, stageLabel: '查询边界战',
  heroPowerDesc: '每 4 个敌方回合可使用一次，所有敌方节点获得 +1 攻击和 +1 生命。' };
encounters.enc_surge_cache = {
  ...encounters.enc_4_avalanche, name: '热 Key 缓存雪崩潮', stageLabel: '缓存压力战',
  heroPowerDesc: '每 3 个敌方回合可使用一次，对己方英雄和随机 1 个己方节点各造成 1 点伤害。己方空场时只伤害英雄。',
};

Object.assign(encounters.enc_elite_race, {"postBattleQuiz": {"question": "并发写入同一个 map 偶发 panic，最先如何验证与修复？", "options": [{"id": "a", "text": "用 go test -race 复现并完整保护共享写入"}, {"id": "b", "text": "增加后台协程"}, {"id": "c", "text": "只在外层 recover"}], "correctOptionId": "a", "explanation": "复现实际执行的共享写入路径。临界区保护完整业务不变量。把竞态检测加入持续测试。", "knowledgeId": "race-condition"}, "postBattleInsight": {"title": "并发写入同一个 map 偶发 panic，最先如何验证与修复？", "summary": "用 go test -race 复现并完整保护共享写入。", "keyPoints": ["复现实际执行的共享写入路径", "临界区保护完整业务不变量", "把竞态检测加入持续测试"], "knowledgeId": "race-condition"}});

Object.assign(encounters.enc_elite_lock_table, {"postBattleQuiz": {"question": "DDL 正在等待元数据锁且接口排队，优先怎么处理？", "options": [{"id": "a", "text": "取消排队 DDL 并核对阻塞长事务后分批迁移"}, {"id": "b", "text": "增加接口副本重试"}, {"id": "c", "text": "并发提交更多 DDL"}], "correctOptionId": "a", "explanation": "识别等待图和阻塞事务。远程调用放在事务外。短等待预算配合分批变更。", "knowledgeId": "long-tx-lock"}, "postBattleInsight": {"title": "DDL 正在等待元数据锁且接口排队，优先怎么处理？", "summary": "取消排队 DDL 并核对阻塞长事务后分批迁移。", "keyPoints": ["识别等待图和阻塞事务", "远程调用放在事务外", "短等待预算配合分批变更"], "knowledgeId": "long-tx-lock"}});

Object.assign(encounters.enc_incident_entry, {"postBattleQuiz": {"question": "灰度期间错误率上升，应该如何控制影响？", "options": [{"id": "a", "text": "冻结扩量并回滚到已验证版本"}, {"id": "b", "text": "立即全量发布"}, {"id": "c", "text": "只关闭错误告警"}], "correctOptionId": "a", "explanation": "灰度观测需要明确指标。发布版本与回滚包保持可追溯。验证恢复后再继续扩量。", "knowledgeId": "deployment"}, "postBattleInsight": {"title": "灰度期间错误率上升，应该如何控制影响？", "summary": "冻结扩量并回滚到已验证版本。", "keyPoints": ["灰度观测需要明确指标", "发布版本与回滚包保持可追溯", "验证恢复后再继续扩量"], "knowledgeId": "deployment"}});

Object.assign(encounters.enc_incident_pressure, {"postBattleQuiz": {"question": "流量与错误率同时飙升，黄金五分钟优先执行什么？", "options": [{"id": "a", "text": "指定指挥，限流止血并核对四项核心指标"}, {"id": "b", "text": "先重启全部实例"}, {"id": "c", "text": "先扩大所有重试次数"}], "correctOptionId": "a", "explanation": "延迟流量错误率饱和度联合判断。止血动作绑定回退条件。记录时间线并保留诊断证据。", "knowledgeId": "golden-five-min-sop"}, "postBattleInsight": {"title": "流量与错误率同时飙升，黄金五分钟优先执行什么？", "summary": "指定指挥，限流止血并核对四项核心指标。", "keyPoints": ["延迟流量错误率饱和度联合判断", "止血动作绑定回退条件", "记录时间线并保留诊断证据"], "knowledgeId": "golden-five-min-sop"}});

// 微挑战与复盘共用知识条目，选项顺序固定，便于重放。
function lesson(knowledgeId: string, title: string, question: string, answers: [string, string, string],
  correctOptionId: 'a' | 'b' | 'c', summary: string, keyPoints: [string, string, string]) {
  return {
    postBattleQuiz: { question, options: answers.map((text, i) => ({ id: ['a', 'b', 'c'][i], text })),
      correctOptionId, explanation: summary, knowledgeId },
    postBattleInsight: { title, summary, keyPoints, knowledgeId },
  };
}

encounters.enc_incident_retry = {
  ...encounters.enc_4_avalanche, name: '重试扩散潮', stageLabel: '重试压力战',
  subtitle: '下游刚刚恢复，积压的重试又同时涌入。', introQuote: '一次失败，多层放大。', skillQuote: '再试一次，再来一波！',
  ...lesson('retry-backoff', '限制重试放大', '三层服务同时重试，怎样避免短时流量被成倍放大？',
    ['每层立即重试三次', '集中在一层重试，限制总次数并加入抖动', '只延长最外层超时'], 'b',
    '多层重试会相乘，应统一控制次数和总耗时，用随机抖动错开请求。',
    ['先判断错误能否恢复。', '写请求需要幂等保障。', '剩余时间不足时及时结束。']),
};
encounters.enc_genesis_chan_block = {
  name: '通道死等淤塞体', stageLabel: '通道阻塞战', subtitle: '接收端早已离场，发送队列还守着最后一扇门。',
  avatarPath: encounters.enc_elite_deadlock.avatarPath,
  heroPowerName: '阻塞屏障', heroPowerDesc: '每 2 个敌方回合可召唤 1 个 2/2 嘲讽节点。',
  introQuote: '等到有人来接，我才让路。', skillQuote: '队尾又堵住了！',
  ...lesson('channel', '让阻塞发送及时退出', '下游提前返回，发送协程如何在取消时退出？',
    ['无限增加通道缓冲', '让接收端直接关闭通道', '用 select 同时等待发送和取消信号'], 'c',
    '发送端等待通道时也要监听取消信号，让整条流水线可以停止。',
    ['约定由发送方负责关闭通道。', '让调用方能取消上游任务。', '用提前退出的用例检查协程是否收回。']),
};
encounters.enc_elite_wild_coro = {
  name: '野协程风暴核', stageLabel: '并发精英压测', subtitle: '没有上限的后台任务正填满每一个空位。',
  avatarPath: encounters.enc_2_leak.avatarPath,
  heroPowerName: '失控分裂', heroPowerDesc: '每个敌方回合可召唤 2 个 1/1 脏请求包，受空位限制。',
  introQuote: '一份任务，分出千百个我。', skillQuote: '再开两条支线！',
  ...lesson('concurrency-budget', '限制在途任务', '突发批量任务打满下游连接池，怎样约束并发量？',
    ['启动任务前获取并发许可', '每条记录都独立启动协程', '等待全部任务结束再统计数量'], 'a',
    '在启动任务前获取许可，才能同时限制运行中的任务和等待资源的协程数量。',
    ['按下游容量分配并发预算。', '等待许可时监听取消信号。', '任务结束时释放许可。']),
};
encounters.enc_surge_replica_lag = {
  name: '主从延迟幻影', stageLabel: '副本追赶战', subtitle: '主库的最新写入还在路上，旧影已为前排撑起护盾。',
  avatarPath: encounters.enc_elite_split_brain.avatarPath,
  heroPowerName: '旧影回放', heroPowerDesc: '每 2 个敌方回合可为攻击最高的无盾敌方节点添加护盾，敌方英雄恢复 2 点可用性。',
  introQuote: '你看到的，是几秒前的我。', skillQuote: '旧影，护住前排！',
  ...lesson('read-write-split', '写后读的一致性', '刚修改资料就读到旧值，怎样保证这次查询读到新值？',
    ['随机换一个从库', '读主库或等待副本追到本次提交位点', '固定等待十毫秒'], 'b',
    '异步复制存在延迟，写后读需要明确的路由策略或提交位点保障。',
    ['记录写入的提交位点。', '对等待副本追赶设置时间上限。', '回主库前评估额外查询压力。']),
};
encounters.enc_elite_bigkey = {
  name: '热点大 Key 膨胀体', stageLabel: '缓存精英压测', subtitle: '一个巨大的集合吞掉带宽，随行节点也在不断膨胀。',
  avatarPath: encounters.enc_4_avalanche.avatarPath,
  heroPowerName: '体积膨胀', heroPowerDesc: '每 2 个敌方回合可使全体敌方节点获得 +1 攻击和 +1 生命。',
  introQuote: '这一把钥匙藏着整座仓库。', skillQuote: '全量载入，继续膨胀！',
  ...lesson('big-key', '拆分大键', '读取热门集合时带宽激增，如何降低一次请求的成本？',
    ['延长过期时间', '提高调用超时', '按访问方式分片并限制单次读取量'], 'c',
    '拆分大键并限制每次返回的数据量，可以减少单次传输和序列化耗时。',
    ['统计键大小和访问频率。', '按业务范围拆分集合。', '分批迁移并观察尾延迟。']),
};
encounters.enc_incident_cascade = {
  name: '超时级联雪崩体', stageLabel: '级联故障战', subtitle: '最慢的一跳拖住上游，寒潮沿调用链倒灌。',
  avatarPath: encounters.enc_4_avalanche.avatarPath,
  heroPowerName: '连锁寒潮', heroPowerDesc: '每 2 个敌方回合可随机冻结 1 个未冻结己方节点，再对全体己方节点造成 1 点伤害。',
  introQuote: '一处超时，整条链路陪我等。', skillQuote: '寒潮沿原路返回！',
  ...lesson('circuit-breaker', '隔离慢依赖', '非核心依赖超时拖慢整条链路，应该先做什么？',
    ['限制并发并对慢依赖熔断降级', '同步等待全部依赖恢复', '让每一层都加倍重试'], 'a',
    '限制慢依赖占用的资源，熔断后走允许的降级路径，给核心请求留出容量。',
    ['向下游传递剩余时间。', '为各依赖隔离并发额度。', '用少量探测请求验证恢复。']),
};
encounters.enc_boss_abyss = {
  name: '混沌仲裁者 · 终极深渊核心', stageLabel: '第十层关底 · 终极深渊', subtitle: '仲裁核心扫描整片战场，等待你暴露最依赖的战术。',
  avatarPath: '/assets/themes/backend-cyber/boss-abyss.webp',
  bodyArtPath: '/assets/themes/backend-cyber/boss-abyss-body.webp',
  heroPowerName: '混沌裁决', heroPowerDesc: '每个敌方回合可召唤 1 个 2/1 突袭节点。',
  introQuote: '让我看看，你靠什么活下来。', skillQuote: '裁决即刻生效！',
  phaseTwoTitle: '自适应反制', phaseTwoQuote: '你的战术，我已看透！',
  phaseTwoDesc: '基础阈值为 21。铺场时，全体己方节点受 2 点伤害，敌方召唤 2/2 嘲讽，此后每次技能群伤 1 并召唤 1/1。护甲流会失去最高攻节点的护盾，英雄受 3 点伤害，此后每次英雄受 3 点伤害并强化随机敌方节点 +1/+1。其余情况冻结己方最高攻节点，敌方获得 5 护甲，此后每次随机冻结 1 个己方节点，敌方获得 2 护甲并对己方英雄造成 1 点伤害。',
  ...lesson('resource-isolation', '按故障范围隔离资源', '某类慢请求占满公共线程池，怎样保护其他核心请求？',
    ['为所有请求延长超时', '按业务分配独立资源预算并限制排队', '让慢请求优先占用全部资源'], 'b',
    '资源隔离为关键业务保留处理能力，防止一类请求耗尽整个服务的容量。',
    ['按业务重要性划分资源池。', '限制每个池的并发量和排队时间。', '演练单个资源池耗尽时的降级行为。']),
};

;

const ENCOUNTER_EXTRA_QUIPS: Record<string, readonly string[]> = {
  enc_genesis_chan_block: [
    '对面已经走了，你还要发吗？', '缓冲区只剩最后一格。', '取消信号传到这里了吗？',
    '再等一位接收者。', '满队列里藏着我的护卫。', '换一条路也会堵住。',
  ],
  enc_elite_wild_coro: [
    '每个任务都能分出新兵！', '并发上限是多少来着？', '谁把最后一个许可拿走了？',
    '队列尽头还有一支大军。', '连接池已经见底了。', '等待的比出战的还多！',
  ],
  enc_surge_replica_lag: [
    '日志还在半路上呢。', '你读到的是昨天的胜利。', '副本只差最后一笔。',
    '给旧版本再套一层盾。', '刚写完就来读？', '下一次回放就能追上。',
  ],
  enc_elite_bigkey: [
    '要一次取走整个集合吗？', '一把钥匙就能填满带宽。', '慢慢拆，我还在长。',
    '一页装不下我的影子。', '只查一个键，怎么会慢？', '看清返回的数据量了吗？',
  ],
  enc_incident_cascade: [
    '下游在等，上游也在等。', '最后一毫秒归我！', '连接池里已经结冰了。',
    '再重试一次，寒潮就更强。', '你的熔断器醒了吗？', '从最慢的一跳开始冻结。',
  ],
  enc_boss_abyss: [
    '你的阵型已经暴露了。', '来多少，我就清多少。', '护盾也有裂开的那一刻。',
    '最强的节点最怕严寒。', '还剩多少余力？', '这次裁决将持续到最后。',
  ],
  enc_1_script: [
    '空字段和负数，网关敢收吗？',
    '脚本循环跑着呢，挡得住几个？',
    '把测试库地址写错也没关系吧？',
    '超大数组发过去了，接稳！',
    '少一个参数校验，多一份惊喜。',
    '联调环境而已，顺便扫下入口。',
  ],
  enc_2_leak: [
    '又开了一批协程，谁记得关？',
    '通道没人收，我就在这耗着。',
    '内存曲线正在悄悄往上爬哦。',
    '超时取消？我假装没听见。',
    '堆栈里全是我的老熟人。',
    '机架还没满，再留几个常驻吧。',
  ],
  enc_3_slow_query: [
    '条件列加函数，索引立刻失效！',
    '连接池开始排队，味道真好。',
    '百万行扫一遍，才花几秒钟嘛。',
    '执行计划？还是别打开吓自己。',
    '排序用上临时表，节奏慢下来！',
    '每多查一列，回表就更热闹。',
  ],
  enc_4_avalanche: [
    '同一秒到期，数据库准备好了吗？',
    '热键刚失效，请求全挤进来了！',
    '没有过期抖动，雪崩才够壮观。',
    '回源队列拉满，挡住算你厉害。',
    '空值也在狂查，穿透最省力了。',
    '冷却管道裂开，谁先扛不住？',
  ],
  enc_5_spike: [
    '零点钟声刚响，峰值还在攀升！',
    '备用容量够吗？再加一倍压测！',
    '限流阈值一松，全链路都得抖。',
    '慢依赖拖住队列，节奏归我了！',
    '想靠重启扛洪峰？只会越堵越紧。',
  ],
  enc_elite_deadlock: [
    '先拿 A 锁再等 B，多整齐的环！',
    '临界区里发网络请求，最安逸。',
    '事务都不放手，谁先超时退出？',
    '等待图画成一个圆，真漂亮。',
    '加锁顺序相反，谁也别想通过。',
    '再来几个并发，把入口彻底冻住。',
  ],
  enc_elite_split_brain: [
    '网络一断，我们俩都是主节点！',
    '旧租约还没觉察，继续写数据！',
    '没有隔离令牌，存储凭啥拦我？',
    '两份账本同时涨，恢复时慢慢对。',
    '仲裁还没落地，主权归我一半！',
    '双主齐发指令，你先拆哪一边？',
  ],
  enc_elite_race: [
    '本地跑十次全绿，线上偏偏崩！',
    '两个协程同时写，谁覆盖算谁的。',
    '没开竞态检测，就当没发生过？',
    '临界区漏锁一行，够你查半夜。',
    '偶现一次的故障，最爱藏在角落。',
    '共享变量裸奔，余额怎么变负了？',
  ],
  enc_boss_deadlock: [
    '四把锁首尾相连，钥匙都在对面。',
    '想解开死锁？先猜猜先放哪把！',
    '持锁等待越久，队列越长越稳。',
    '整座监牢的线程都在原地打转。',
    '重连风暴一起来，锁竞争翻倍！',
    '只有统一顺序，才配走出这里。',
  ],
  enc_elite_lock_table: [
    '长事务还没提交，DDL 继续排队！',
    '元数据锁一卡，整张表都安静了。',
    '把远程调用放进事务，稳稳占锁。',
    '连接池很快见底，还不赶紧拆？',
    '大批量更新不分批，行锁全升级！',
    '等待队列排到门口了，听见了吗？',
  ],
  enc_boss_partition: [
    '机房链路一抖，两颗魂同时苏醒！',
    '多数派不在你那边，写入照常！',
    '纪元号都没递增，拿什么防旧主？',
    '分区恢复那一刻，冲突才最精彩。',
    '两份主权互不让步，来仲裁吧！',
    '脑裂双魂联手，防线守得住吗？',
  ],
  enc_incident_entry: [
    '灰度刚放 5%，告警灯先亮了！',
    '兼容字段改了含义，旧版全懵！',
    '还没看清指标，怎么敢继续扩量？',
    '回滚包准备好了吗？现在就测！',
    '日志里刷满解码错，真热闹啊。',
    '小流量先踩雷，算我提醒你了。',
  ],
  enc_incident_retry: [
    '超时一次，三层上游一起重试！',
    '没有退避抖动，流量瞬间翻十倍！',
    '重试风暴最喜欢打刚恢复的节点。',
    '错误率越高，我的援军就越多！',
    '不设重试预算，谁也别想降温。',
    '一层放大三倍，三层就是海啸！',
  ],
  enc_incident_pressure: [
    '黄金五分钟倒计时，手忙脚乱了吗？',
    '报错和延迟齐飞，先保核心链路！',
    '乱重启只会丢光现场证据哦。',
    '限流、降级、回滚，顺序别搞反！',
    '全员告警响成一片，盯紧大盘！',
    '止血慢一拍，雪球滚成山！',
  ],
  enc_surge_entry: [
    '查询边界失守，慢请求全涌进来！',
    '热点参数没走索引，开始扫表！',
    '小流量没事，并发一高立刻原形毕露。',
    '接口还没设超时，慢慢等我扫完。',
    '回表次数翻倍，磁盘开始发烫！',
    '第一关热身而已，先把计划看清。',
  ],
  enc_surge_cache: [
    '缓存命中率骤降，后端顶得住吗？',
    '大键刷新撞车，回源瞬间拉满！',
    '热点突袭一轮接一轮，稳住阵脚！',
    '单键合并没开，千个请求一起查库。',
    '预热还没跑完，流量已经冲进门！',
    '守住缓存层，别让压力直灌底层！',
  ],
};

const reactions: Record<string, [NonNullable<EncounterPresentation['breakoutStyle']>, string, string]> = {
  enc_1_script: ['glitch', '这条输入被拦住了！', '最后一批脚本，执行！'],
  enc_2_leak: ['tentacles', '你切断了我的触手！', '还剩一条协程在等。'],
  enc_3_slow_query: ['radar', '扫描光束偏了！', '最后一行就在眼前。'],
  enc_4_avalanche: ['frost', '冷却管道裂开了！', '最后一波回源！'],
  enc_5_spike: ['flood', '峰顶被削掉了！', '洪峰还没退！'],
  enc_elite_deadlock: ['chains', '锁链断了一环！', '还有一把锁！'],
  enc_elite_split_brain: ['twin', '另一颗核心受损了！', '旧主还在写入。'],
  enc_elite_race: ['glitch', '你抓到了竞态！', '最后一次并发写入！'],
  enc_boss_deadlock: ['chains', '监牢竟然裂开了！', '我会锁住最后一道门！'],
  enc_elite_lock_table: ['chains', '谁中断了事务？', '等我提交最后一行！'],
  enc_boss_partition: ['twin', '两边都感到了冲击！', '最后的主权属于我！'],
  enc_surge_entry: ['radar', '你找到了索引！', '还差最后一次回表。'],
  enc_surge_cache: ['frost', '命中率开始回升了！', '热点又要失效了！'],
  enc_incident_entry: ['glitch', '灰度被暂停了！', '最后一个实例还在。'],
  enc_incident_retry: ['flood', '这次重试被截断了！', '还剩最后一次机会。'],
  enc_incident_pressure: ['radar', '告警声变小了！', '最后一批流量来了！'],
  enc_genesis_chan_block: ['chains', '队列松动了！', '我还守着最后一个空位。'],
  enc_elite_wild_coro: ['tentacles', '一整队都被收回了！', '再给我一个许可！'],
  enc_surge_replica_lag: ['twin', '旧影裂开了！', '快追上主库了！'],
  enc_elite_bigkey: ['tentacles', '你拆掉了一大片！', '最后一个分片还在！'],
  enc_incident_cascade: ['frost', '你截断了寒潮！', '最后一跳还在等待！'],
  enc_boss_abyss: ['radar', '这招超出了预测！', '裁决核心进入极限！'],
};
const ENCOUNTER_BODY_ART: Record<string, string> = {
  enc_1_script: '/assets/themes/backend-cyber/boss-dirty-script-body.webp',
  enc_incident_entry: '/assets/themes/backend-cyber/boss-dirty-script-body.webp',
  enc_2_leak: '/assets/themes/backend-cyber/boss-goroutine-leak-body.webp',
  enc_elite_race: '/assets/themes/backend-cyber/boss-goroutine-leak-body.webp',
  enc_elite_wild_coro: '/assets/themes/backend-cyber/boss-wild-coro-body.webp',
  enc_3_slow_query: '/assets/themes/backend-cyber/boss-slow-query-body.webp',
  enc_surge_entry: '/assets/themes/backend-cyber/boss-slow-query-body.webp',
  enc_4_avalanche: '/assets/themes/backend-cyber/boss-cache-avalanche-body.webp',
  enc_surge_cache: '/assets/themes/backend-cyber/boss-cache-avalanche-body.webp',
  enc_incident_pressure: '/assets/themes/backend-cyber/boss-cache-avalanche-body.webp',
  enc_incident_retry: '/assets/themes/backend-cyber/boss-cache-avalanche-body.webp',
  enc_elite_bigkey: '/assets/themes/backend-cyber/boss-cache-avalanche-body.webp',
  enc_incident_cascade: '/assets/themes/backend-cyber/boss-cache-avalanche-body.webp',
  enc_5_spike: '/assets/themes/backend-cyber/boss-spike-body.webp',
  enc_elite_deadlock: '/assets/themes/backend-cyber/boss-deadlock-body.webp',
  enc_boss_deadlock: '/assets/themes/backend-cyber/boss-deadlock-body.webp',
  enc_elite_lock_table: '/assets/themes/backend-cyber/boss-deadlock-body.webp',
  enc_genesis_chan_block: '/assets/themes/backend-cyber/boss-deadlock-body.webp',
  enc_elite_split_brain: '/assets/themes/backend-cyber/boss-partition-body.webp',
  enc_boss_partition: '/assets/themes/backend-cyber/boss-partition-body.webp',
  enc_surge_replica_lag: '/assets/themes/backend-cyber/boss-partition-body.webp',
  enc_boss_abyss: '/assets/themes/backend-cyber/boss-abyss-body.webp',
};
for (const [id, encounter] of Object.entries(encounters)) {
  [encounter.breakoutStyle, encounter.heavyHitQuote, encounter.lowHpQuote] = reactions[id];
  encounter.bodyArtPath = encounter.bodyArtPath ?? ENCOUNTER_BODY_ART[id];
  encounter.knowledgeId = encounter.postBattleQuiz.knowledgeId;
  const base = [encounter.introQuote, encounter.skillQuote, ...(encounter.phaseTwoQuote ? [encounter.phaseTwoQuote] : [])];
  encounter.idleQuips = ENCOUNTER_EXTRA_QUIPS[id];
  encounter.tapQuips = [...new Set([...base, ...encounter.idleQuips])];
}
