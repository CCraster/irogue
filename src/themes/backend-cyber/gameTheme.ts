import { campaigns } from './campaigns';
import type { ThemePack } from '../types';
import { events } from './events';
import { confusedPairs } from './confusedPairs';
import { cards } from './cards';
import { encounters } from './encounters';
import { knowledgeDomains, knowledgeIndex } from './knowledgeIndex';
import { relics } from './relics';

const heroClasses: ThemePack['heroClasses'] = {
  concurrency: {
    tapQuips: [
      '协程轻装上阵，退出也要准时。',
      '队列有边界，风扇才有余量。',
      '先管生命周期，再谈吞吐。',
      '别让后台任务悄悄游离在视野外。',
      '算力够用时，一波铺场最讲节奏。',
      '共享状态加好锁，突袭才不翻车。',
      '上下文取消一响，全员立刻收队。',
      '小兵成群，光环亮起就能改写战局。',
      '调度器已预热，下张低费卡准备就绪。',
      '通道通畅，延迟低到几乎感觉不到。',
    ],
    starterRelicId: 'relic_class_concurrency', strategyDescription: '低费突袭与衍生节点快速铺场，再以攻击光环和场面减费形成爆发。首个英雄技能免费。',
    v2StrategyDescription: '低费突袭与衍生节点快速铺场，每回合第 2、3 张牌触发额外算力与补牌形成连续爆发。首个英雄技能免费。',
    name: '并发调度流', title: '协程统帅', tagline: '集结轻兵，抢占先机。',
    avatarPath: '/assets/themes/backend-cyber/hero-concurrency.webp',
    bodyArtPath: '/assets/themes/backend-cyber/hero-concurrency-body.webp',
    heroPowerName: 'go func()', heroPowerDesc: '2 算力：召唤 1 个 1/1 突袭协程兵。', knowledgeId: 'go-goroutine',
    loadTrait: {
      name: '高吞吐',
      shortDesc: '6～9 负载首次手打牌：获得 1 点当前算力',
      popoverRule: '高载首次出牌 +1 算力',
      fullDesc: '己方每回合首次手打牌结算后处于 6～9 负载，获得 1 点当前算力（可临时超过算力上限）。满场且负载 ≥ 6 时，英雄技能仍可降载 3 点并使最左侧友方 +1 攻击。',
    },
  },
  resilience: {
    tapQuips: [
      '先稳住核心，再收拾告警。',
      '护盾有预算，重试也一样。',
      '切换之前，先确认谁是主。',
      '入口拦住异常，后排就能安心输出。',
      '熔断不是认输，是为了更快恢复。',
      '单点扛不住时，多活防线自然接上。',
      '一层护甲一分底气，洪峰来也不慌。',
      '缓存热键护好了，数据库才能喘口气。',
      '能降级保核心，就绝不让整条链路垮掉。',
      '演练过一百次的切流，上场自然从容。',
    ],
    starterRelicId: 'relic_class_resilience', strategyDescription: '开战获得 1 点护甲。以护盾和嘲讽守住场面，每回合首次破盾再得 1 点护甲。',
    v2StrategyDescription: '以护盾、嘲讽与护甲构筑稳固防线，每回合首次破盾获得 1 点护甲，通过护甲联动反击对手。',
    name: '高可用容灾流', title: '容灾守卫', tagline: '稳住阵线，积蓄反击。',
    avatarPath: '/assets/themes/backend-cyber/hero-resilience.webp',
    bodyArtPath: '/assets/themes/backend-cyber/hero-resilience-body.webp',
    heroPowerName: '熔断护体',
    heroPowerDesc: '消耗 2 算力，己方英雄恢复 1 点可用性，首个存活友方节点 +0/+1。己方空场时，英雄改为恢复 2 点可用性。',
    v2HeroPowerDesc: '2 算力：己方英雄获得 1 点可用性护甲，并使首个存活友方节点 +0/+1。',
    knowledgeId: 'circuit-breaker',
    loadTrait: {
      name: '熔断保护',
      shortDesc: '6～9 负载首次手打牌：护甲 +1（已破盾则追加打敌英雄 1）',
      popoverRule: '高载首次出牌 +1 护甲（已破盾追加伤敌 1）',
      fullDesc: '己方每回合首次手打牌结算后处于 6～9 负载，获得 1 点护甲；若本回合已有友方护盾破碎，额外对敌方英雄造成 1 点伤害。',
    },
  },
  ops: {
    tapQuips: [
      '先看火焰图，再调风扇。',
      '指标告诉方向，堆栈给出位置。',
      '止血要快，结论要有证据。',
      '冻住关键威胁，再补上一记精准拆解。',
      '链路探针亮起，慢节点无处可藏。',
      '改动先灰度，回滚包永远在手边。',
      '抓到根因之前，先别盲目扩副本。',
      '黄金五分钟，节奏比手速更重要。',
      '全链路追踪就位，每一跳都清清楚楚。',
      '清理掉多余噪音，关键信号一眼就能看见。',
    ],
    starterRelicId: 'relic_class_ops', strategyDescription: '每战首个指令结算后获得 1 点算力。用节点冻结目标，再用指令或技能追击，伤害加 1。',
    v2StrategyDescription: '每回合第 1、3 张指令均返还算力，冻结目标受到额外 2 点伤害，配合精准探针与指令连招清场直伤。',
    name: '精准运维流', title: '链路猎手', tagline: '锁定弱点，精准清场。',
    avatarPath: '/assets/themes/backend-cyber/hero-ops.webp',
    bodyArtPath: '/assets/themes/backend-cyber/hero-ops-body.webp',
    heroPowerName: '链路探针',
    heroPowerDesc: '2 算力：对生命最低的敌方节点造成 2 点伤害，同生命时选最前方节点；敌方没有节点时对敌方英雄造成 2 点伤害。',
    v2HeroPowerDesc: '2 算力：对生命最低的敌方节点（无则敌方英雄）造成 3 点伤害并获 1 点护甲；若消灭敌方节点获得 1 点算力。',
    knowledgeId: 'tracing',
    loadTrait: {
      name: '故障反灌',
      shortDesc: '6～9 负载且敌有冻结节点：负载 -2 并打敌英雄 2',
      popoverRule: '高载且敌冻结时降载 2 并伤敌 2',
      fullDesc: '己方手打牌结算后处于 6～9 负载且敌方存在冻结节点时，负载 -2 并对敌方英雄造成 2 点伤害（每回合一次，未满足冻结条件时保留触发机会）。',
    },
  },
};

export const gameTheme: ThemePack = {
  id: 'backend-cyber', name: '赛博机房：核心决战', subtitle: '构筑战术牌组 · 穿越十层主题战役',
  description: '化身架构师核心，调度协程与服务节点穿越压力战、精英压测与架构决策。战斗规则直白可算，架构图鉴用通用原理解释每张牌的工程类比。',
  badgeText: '服务端架构',
  terminology: {
    energyName: '算力', energyUnit: '核', hpName: '可用性', unitTypeName: '服务节点',
    spellTypeName: '运维指令', relicName: '架构插件', overloadName: '技术债', codexName: '架构图鉴',
    keywords: {
      taunt: { label: '网关拦截', shortDesc: '嘲讽：敌方必须先攻击具有嘲讽的节点。' },
      shield: { label: '熔断护盾', shortDesc: '护盾：抵挡下一次伤害。' },
      rush: { label: '协程突袭', shortDesc: '突袭：上场当回合可攻击敌方节点。' },
      onPlay: { label: '入场回调', shortDesc: '入场：从手牌打出时触发效果。' },
      onDeath: { label: '宕机回调', shortDesc: '宕机：节点被摧毁时触发效果。' },
      freeze: { label: 'STW冻结', shortDesc: '冻结：跳过下一次攻击机会，持续到其下个回合结束。' },
      overload: { label: '技术债', shortDesc: '过载：下回合锁定对应算力。' },
    },
    mapNodeLabels: { battle: '压力战', elite: '精英压测', event: '架构决策', camp: '调优营地', market: '资源市场', lab: '架构实验室', boss: '终极洪峰' },
    archetypeLabels: {
      data: { name: '数据一致性', tagline: '索引、事务与补偿，构建稳定的数据链路。' },
      starter: { name: '基础接入栈', tagline: '接入、调用与配置，先搭起可靠的起点。' },
      swarm: { name: '协程铺场', tagline: '快速派出节点，用团队增益集中进攻。' },
      defense: { name: '护盾高可用', tagline: '拦截冲击、恢复可用性，让集群继续运行。' },
      control: { name: '控制运维', tagline: '冻结、摘流与定点处置，为反击争取时间。' },
    },
  },
  palette: {
    boardBgTop: '#080e24', boardBgBottom: '#15102e', gridLine: 'rgba(85, 223, 255, 0.10)',
    laneGlow: 'rgba(85, 223, 255, 0.24)', playerAccent: '#55dfff', enemyAccent: '#ff668c',
    energyColor: '#ffd166', shieldColor: '#76aaff', tauntColor: '#ffc078', freezeColor: '#a3f0ff',
    dangerColor: '#ff4d6d', healColor: '#6aeda9', cardBg: '#121b35', cardBorder: '#536d9d',
  },
  hero: {
    ...heroClasses.concurrency,
    name: '架构师核心', title: 'Go 分布式集群总控',
  },
  heroClasses,
  scenes: {
    homeBg: '/assets/themes/backend-cyber/scenes/home-bg.webp',
    homeKnight: '/assets/themes/backend-cyber/scenes/home-knight.webp',
    boardDesktop: '/assets/themes/backend-cyber/scenes/board-desktop.webp',
    boardPortrait: '/assets/themes/backend-cyber/scenes/board-portrait.webp',
    eventBg: '/assets/themes/backend-cyber/scenes/event-bg.webp',
    campBg: '/assets/themes/backend-cyber/scenes/camp-bg.webp',
    rewardBg: '/assets/themes/backend-cyber/scenes/reward-hall-bg.webp',
    logoEmblem: '/assets/themes/backend-cyber/logo-emblem.webp',
  },
  campaigns, cards, relics, encounters, events, confusedPairs, knowledgeDomains, knowledgeEntries: knowledgeIndex,
};
