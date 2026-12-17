import type { KnowledgeEntry } from '../types';
import { knowledgeIndex } from './knowledgeIndex';
export { knowledgeDomains } from './knowledgeIndex';

/** Go核心片段省略标准库导入；仓储接口表达原子条件写、持久化和错误契约。 */
const entries: Omit<KnowledgeEntry, 'title'>[] = [
  {
    "id": "cache",
    "domainId": "cache-read",
    "badge": "缓存",
    "oneLiner": "用可重建的近端副本缩短高频数据读取路径。",
    "plainExplanation": "缓存保存高频数据的副本，命中时可以减少原始存储读取。过期、淘汰和更新会改变数据新鲜度，源数据仍需持久化。",
    "mechanicLink": "缓存把常用情报留在近处，命中一次便替后方数据库挡下一次冲击。",
    "goPracticeTip": "Go 读取时区分未命中和服务错误，为回源设置截止时间。",
    "codeSnippet": "func read(ctx context.Context, key string) ([]byte, error) {\n    if value, ok := cache.Get(key); ok {\n        return value, nil\n    }\n    callCtx, cancel := context.WithTimeout(ctx, 100*time.Millisecond)\n    defer cancel()\n    value, err := source.Load(callCtx, key)\n    if err != nil { return nil, err }\n    cache.Set(key, value, time.Minute)\n    return value, nil\n}",
    "painPoint": "每次读取都查询持久库，高峰时连接池排队拖慢整个接口。",
    "workingPrinciple": [
      "按访问键读取近端副本",
      "未命中时在截止时间内查询事实源",
      "回填带有效期的数据并统计命中率"
    ],
    "tradeoffsAndPitfalls": [
      "缓存故障与键不存在要分别处理",
      "容量、有效期和新鲜度一起评估"
    ],
    "relatedIds": [
      "cache-aside",
      "cache-failures"
    ]
  },
  {
    "id": "cache-aside",
    "domainId": "cache-read",
    "badge": "Cache Aside",
    "oneLiner": "应用负责缓存与数据库之间的读写顺序。",
    "plainExplanation": "读请求先查缓存，未命中后查数据库并回填。写请求常先提交数据库再删除缓存，但并发回填仍可能写入旧值。",
    "mechanicLink": "旁路缓存接住重复读取，为整排节点展开抵御回源冲击的护幕。",
    "goPracticeTip": "提交成功后可靠失效缓存，按一致性要求增加版本校验或补偿队列。",
    "codeSnippet": "func update(ctx context.Context, row Row) error {\n    if err := repo.Save(ctx, row); err != nil {\n        return err\n    }\n    if err := cache.Delete(ctx, row.ID); err != nil {\n        // 可靠失效任务按键与版本去重，重试沿用原版本。\n        return invalidations.Enqueue(ctx, row.ID, row.Version)\n    }\n    return nil\n}",
    "painPoint": "数据库已经更新，缓存旧值却持续被读取。",
    "workingPrinciple": [
      "读请求先缓存后持久库",
      "写入先提交数据库再触发缓存失效",
      "失效失败入可靠任务并按版本修复"
    ],
    "tradeoffsAndPitfalls": [
      "读写并发仍可能把旧值回填",
      "强一致查询需要绕过异步副本"
    ],
    "relatedIds": [
      "cache",
      "idempotency"
    ]
  },
  {
    "id": "cache-penetration",
    "domainId": "cache-read",
    "badge": "缓存穿透",
    "oneLiner": "反复查询不存在的数据使请求持续回源。",
    "plainExplanation": "缓存里没有而数据库也不存在的键，可能反复触发查询。输入校验、短期空值缓存与布隆过滤器可组合使用，空值也需失效策略。",
    "mechanicLink": "查无此物的请求反复敲门，入口校验与布隆哨盾合力挡住空跑的敌兵。",
    "goPracticeTip": "Go 在入口校验键格式，空结果设置短 TTL 并避免无限缓存恶意键。",
    "codeSnippet": "func loadValid(ctx context.Context, id string) (Row, error) {\n    if !validID(id) { return Row{}, ErrInvalidID }\n    if emptyCache.Contains(id) { return Row{}, ErrNotFound }\n    row, err := repo.Load(ctx, id)\n    if errors.Is(err, ErrNotFound) {\n        emptyCache.Put(id, 5*time.Second)\n    }\n    return row, err\n}",
    "painPoint": "大量不存在的标识绕过缓存，每次都消耗数据库查询。",
    "workingPrinciple": [
      "入口拒绝格式越界的键",
      "过滤器筛掉确认不存在的键",
      "事实源查空后写短期空值"
    ],
    "tradeoffsAndPitfalls": [
      "过滤器更新滞后会误挡新数据",
      "空值缓存需限容量且区分服务故障"
    ],
    "relatedIds": [
      "bloom-filter",
      "dirty-request"
    ]
  },
  {
    "id": "cache-breakdown",
    "domainId": "cache-read",
    "badge": "缓存击穿",
    "oneLiner": "一个热键过期也能压垮回源链路。",
    "plainExplanation": "大量并发请求同时遇到热点键失效，会集中读取数据库。同键合并回源或提前刷新可缓解冲击，仍需限制跨实例总并发。",
    "mechanicLink": "一个热点护盾失效就引来集中冲击，同键回源合并让众多请求共用一次补给。",
    "goPracticeTip": "Go 合并回源时给实际查询独立超时，避免等待者无限堆积。",
    "codeSnippet": "func merged(ctx context.Context, key string) (any, error) {\n    result := group.DoChan(key, func() (any, error) {\n        queryCtx, cancel := context.WithTimeout(serviceCtx, 100*time.Millisecond)\n        defer cancel()\n        return repo.Load(queryCtx, key)\n    })\n    select {\n    case <-ctx.Done(): return nil, ctx.Err()\n    case value := <-result: return value.Val, value.Err\n    }\n}",
    "painPoint": "一个热门键刚过期，数千个等待者同时回源。",
    "workingPrinciple": [
      "检测热点未命中",
      "按键合并正在进行的查询",
      "查询完成后回填并唤醒等待者"
    ],
    "tradeoffsAndPitfalls": [
      "进程内合并覆盖各自实例",
      "等待者取消与共享查询预算分开"
    ],
    "relatedIds": [
      "singleflight",
      "hot-key"
    ]
  },
  {
    "id": "cache-avalanche",
    "domainId": "cache-read",
    "badge": "缓存雪崩",
    "oneLiner": "大量键或缓存服务同时失效造成集中回源。",
    "plainExplanation": "集中到期会让大量请求同时访问数据库，缓存集群故障也会造成类似现象。随机化过期时间只能缓解集中到期，还需回源限流与降级。",
    "mechanicLink": "护盾成片消散时敌潮齐至，错开到期时间与限制回源能保住最后防线。",
    "goPracticeTip": "Go 设置 TTL 抖动时使用有界范围，演练整个缓存不可用的场景。",
    "codeSnippet": "func fill(ctx context.Context, key string, body []byte) error {\n    base := 60 * time.Second\n    jitter := time.Duration(rand.IntN(15000)) * time.Millisecond\n    if err := sourceSlots.Acquire(ctx, 1); err != nil {\n        return err\n    }\n    defer sourceSlots.Release(1)\n    return cache.Set(ctx, key, body, base+jitter)\n}",
    "painPoint": "大量键同时失效，数据库连接被回源流量瞬间占满。",
    "workingPrinciple": [
      "统计失效范围和源库负载",
      "分散到期时间并预热热点",
      "回源受并发预算限制并按协议降级"
    ],
    "tradeoffsAndPitfalls": [
      "抖动只能缓解集中到期",
      "缓存集群故障需要独立限流与备用读取"
    ],
    "relatedIds": [
      "cache-failures",
      "degradation"
    ]
  },
  {
    "id": "hot-data",
    "domainId": "cache-read",
    "badge": "热点数据",
    "oneLiner": "采样访问键及频次，识别高频集合与更新节奏。",
    "plainExplanation": "热点可以是对象集合、排行榜或用户群，并不限于一个键。应结合请求分布、更新频率和一致性要求选择缓存范围。",
    "mechanicLink": "将最常取用的情报放到缓存前哨，后方主库便能腾出力量应对其他任务。",
    "goPracticeTip": "Go 统计访问频率时限制指标标签基数，按业务类别聚合。",
    "codeSnippet": "func sample(keys []string, buckets int) []uint64 {\n    counts := make([]uint64, buckets)\n    for _, key := range keys {\n        h := fnv.New64a()\n        _, _ = h.Write([]byte(key))\n        index := h.Sum64() % uint64(buckets)\n        counts[index]++\n    }\n    return counts\n}",
    "painPoint": "流量集中在少数数据集合，按平均容量扩容仍然过载。",
    "workingPrinciple": [
      "采样访问键及频次",
      "识别高频集合与更新节奏",
      "按一致性要求选择预热和分层缓存"
    ],
    "tradeoffsAndPitfalls": [
      "统计标签要限制基数",
      "高频且频繁变更的数据容易产生失效风暴"
    ],
    "relatedIds": [
      "hot-key",
      "metrics"
    ]
  },
  {
    "id": "hot-key",
    "domainId": "cache-read",
    "badge": "热点 Key",
    "oneLiner": "单个键会把负载集中到一个分片。",
    "plainExplanation": "即使集群总容量充裕，单键所在分片也可能先达到上限。本地缓存、请求合并和业务拆分都需要结合更新频率评估。",
    "mechanicLink": "整股敌潮挤向同一分片，局部防线的承载决定这一轮能否守住。",
    "goPracticeTip": "Go 本地缓存设容量和短 TTL，失效通知失败时也能最终过期。",
    "codeSnippet": "func hotRead(ctx context.Context, key string) (any, error) {\n    if cached, ok := local.Get(key); ok {\n        return cached, nil\n    }\n    value, err := mergedRead(ctx, key)\n    if err != nil { return nil, err }\n    local.Put(key, value, 2*time.Second)\n    return value, nil\n}",
    "painPoint": "集群总负载很低，单个键所在分片却已经饱和。",
    "workingPrinciple": [
      "观测键级访问偏斜",
      "将短期只读副本放到进程内",
      "同键失效合并回源并限制刷新并发"
    ],
    "tradeoffsAndPitfalls": [
      "本地副本会增加一致性延迟",
      "拆分计数键还需要可靠聚合语义"
    ],
    "relatedIds": [
      "singleflight",
      "cache-breakdown"
    ]
  },
  {
    "id": "big-key",
    "domainId": "cache-read",
    "badge": "大 Key",
    "oneLiner": "单个值或集合过大会放大单次操作成本。",
    "plainExplanation": "大对象会增加网络传输、序列化与内存占用，集合操作还可能占用较长处理时间。它与访问频率高的热键是不同维度。",
    "mechanicLink": "一只过重的补给箱拖慢整条队列，拆分与限量读取让战线重新流动。",
    "goPracticeTip": "Go 写入前限制编码后的体积，集合采用分页与分批删除。",
    "codeSnippet": "func put(ctx context.Context, key string, value any) error {\n    body, err := json.Marshal(value)\n    if err != nil {\n        return err\n    }\n    if len(body) > 64*1024 {\n        return ErrTooLarge\n    }\n    return store.Put(ctx, key, body)\n}",
    "painPoint": "一次读取大集合占满网络和解码内存，其他请求被拖慢。",
    "workingPrinciple": [
      "记录编码体积与集合元素数",
      "超限对象拆分为可分页结构",
      "分批读取与删除并监控处理耗时"
    ],
    "tradeoffsAndPitfalls": [
      "大键与热键分别衡量",
      "单次全量遍历可能阻塞存储线程"
    ],
    "relatedIds": [
      "redis",
      "hot-key"
    ]
  },
  {
    "id": "bloom-filter",
    "domainId": "cache-read",
    "badge": "布隆过滤器",
    "oneLiner": "可以判断一定不存在，可能存在仍要查询。",
    "plainExplanation": "位图与多个哈希函数以较小空间表示集合，存在误判。标准布隆过滤器不适合直接删除元素，构建滞后还需处理新数据。",
    "mechanicLink": "哨盾先筛掉集合之外的探路请求，为数据库守住宝贵余量。",
    "goPracticeTip": "Go 先确认过滤器已覆盖查询范围，新写入与过滤器更新按明确顺序处理。",
    "codeSnippet": "func lookup(ctx context.Context, id string) (Row, error) {\n    // 过滤器完整覆盖已发布的查询范围后启用快速拒绝。\n    if filter.Ready() {\n        if !filter.MayContain(id) {\n            return Row{}, ErrNotFound\n        }\n    }\n    return repo.Load(ctx, id)\n}",
    "painPoint": "随机不存在键频繁穿透缓存，精确集合又占用太多内存。",
    "workingPrinciple": [
      "用多个哈希把现有键写入位图",
      "查询检查对应位是否全为一",
      "可能存在的键继续查询事实源"
    ],
    "tradeoffsAndPitfalls": [
      "标准实现存在假阳性并消耗回源",
      "直接清位删除会伤及其他键"
    ],
    "relatedIds": [
      "cache-penetration",
      "cache"
    ]
  },
  {
    "id": "singleflight",
    "domainId": "cache-read",
    "badge": "Singleflight",
    "oneLiner": "同进程、同键的在途调用共享一次执行。",
    "plainExplanation": "Singleflight 合并同时进行的调用，执行结束后再次请求仍会重新执行。它承担重复抑制，缓存结果和跨进程互斥需要另外设计。",
    "mechanicLink": "同键请求共用一次回源，既挡住重复冲击，也释放系统余量。",
    "goPracticeTip": "Go 的键需包含租户和权限范围；等待者取消与实际查询超时分别设计。",
    "codeSnippet": "func shared(ctx context.Context, scope, key string) (any, error) {\n    scoped := scope + \":\" + key\n    result := group.DoChan(scoped, func() (any, error) {\n        queryCtx, cancel := context.WithTimeout(serviceCtx, time.Second)\n        defer cancel()\n        return repo.LoadAuthorized(queryCtx, scope, key)\n    })\n    select {\n    case <-ctx.Done(): return nil, ctx.Err()\n    case r := <-result: return r.Val, r.Err\n    }\n}",
    "painPoint": "并发请求重复执行相同慢查询，资源随请求数成倍消耗。",
    "workingPrinciple": [
      "用含权限范围的键登记进行中调用",
      "首个调用执行实际查询",
      "其他等待者共享结果并各自响应取消"
    ],
    "tradeoffsAndPitfalls": [
      "调用结束后仍需缓存才能复用",
      "跨实例请求需要额外的源库预算"
    ],
    "relatedIds": [
      "cache-breakdown",
      "context"
    ]
  },
  {
    "id": "redis",
    "domainId": "cache-read",
    "badge": "Redis",
    "oneLiner": "内存数据结构服务常用于热数据。",
    "plainExplanation": "Redis 提供字符串、哈希和集合等结构，常承担缓存与计数任务。持久化、复制和淘汰策略会影响数据可靠性与容量。",
    "mechanicLink": "热数据挡在数据库之前，缓存命中便卸去一次回源冲击。",
    "goPracticeTip": "Go 连接池、超时和返回错误都要显式处理，避免把缓存当唯一事实源。",
    "codeSnippet": "func cached(ctx context.Context, key string) (any, error) {\n    v, err := client.Get(ctx, key).Result()\n    if errors.Is(err, redis.Nil) {\n        return load(ctx, key)\n    }\n    if err != nil {\n        return nil, err\n    }\n    return decode(v)\n}",
    "painPoint": "连接池被慢命令占满，缓存读取失败又放大源库压力。",
    "workingPrinciple": [
      "选择匹配访问模式的数据结构",
      "配置连接池、命令超时与淘汰",
      "按未命中和服务故障分别处理"
    ],
    "tradeoffsAndPitfalls": [
      "持久化与异步复制影响丢失窗口",
      "大集合操作需要分页与体积上限"
    ],
    "relatedIds": [
      "big-key",
      "cache-aside"
    ]
  },
  {
    "id": "spof",
    "domainId": "runtime-observability",
    "badge": "单点故障 SPOF",
    "oneLiner": "一个组件失效就中断整条关键链路。",
    "plainExplanation": "冗余实例只能解决其覆盖的故障域，共享电源或数据库仍可能成为单点。故障转移还依赖检测、备用容量与数据可用性。",
    "mechanicLink": "唯一的枢纽倒下便切断补给，为关键位置准备接替者才能延续战线。",
    "goPracticeTip": "Go 客户端应通过服务发现选择多个地址，验证连接重建。",
    "codeSnippet": "func choose(ctx context.Context, endpoints []string) (string, error) {\n    for _, endpoint := range endpoints {\n        probeCtx, cancel := context.WithTimeout(ctx, 50*time.Millisecond)\n        err := probe(probeCtx, endpoint)\n        cancel()\n        if err == nil { return endpoint, nil }\n        if ctx.Err() != nil { return \"\", ctx.Err() }\n    }\n    return \"\", ErrUnavailable\n}",
    "painPoint": "唯一实例失效后全部请求中断，重启期间缺少接管者。",
    "workingPrinciple": [
      "绘出服务及共享依赖故障域",
      "为关键路径准备独立冗余",
      "演练检测、接管和客户端重连"
    ],
    "tradeoffsAndPitfalls": [
      "多个实例共享存储仍可能有单点",
      "备用节点需要可用容量和数据"
    ],
    "relatedIds": [
      "failover",
      "high-availability"
    ]
  },
  {
    "id": "single-bottleneck",
    "domainId": "runtime-observability",
    "badge": "单点瓶颈",
    "oneLiner": "对齐吞吐与排队指标，区分CPU、连接池和存储热点。",
    "plainExplanation": "CPU、连接池或单分片都可能成为吞吐瓶颈。瓶颈并不等于已经发生故障，需要测量排队与利用率。",
    "mechanicLink": "最窄的通道决定援军到达速度，找到拥塞处才能让扩容的力量抵达前线。",
    "goPracticeTip": "Go 结合 pprof 与连接池统计定位等待点，再决定扩容或优化。",
    "codeSnippet": "func observePool(db *sql.DB, previous sql.DBStats) {\n    current := db.Stats()\n    waits := current.WaitCount - previous.WaitCount\n    duration := current.WaitDuration - previous.WaitDuration\n    observeOpen(current.OpenConnections)\n    observeInUse(current.InUse)\n    observeWaitCount(waits)\n    observeWaitDuration(duration)\n}",
    "painPoint": "扩容应用实例后吞吐仍停滞，所有请求都在等待同一资源。",
    "workingPrinciple": [
      "对齐吞吐与排队指标",
      "区分CPU、连接池和存储热点",
      "针对饱和资源优化后复测"
    ],
    "tradeoffsAndPitfalls": [
      "提高并发可能只增加排队",
      "瓶颈会随优化迁移到其他依赖"
    ],
    "relatedIds": [
      "pprof",
      "concurrency-budget"
    ]
  },
  {
    "id": "high-performance",
    "domainId": "runtime-observability",
    "badge": "高性能",
    "oneLiner": "在给定资源与负载下获得更高吞吐和更低延迟。",
    "plainExplanation": "平均耗时下降不代表尾延迟改善，无界并发也可能降低有效吞吐。性能比较需要相同输入、资源和错误率。",
    "mechanicLink": "相同算力完成更多有效动作、缩短等待，便能在同一轮抢得更多先机。",
    "goPracticeTip": "Go 用基准测试观察分配量，并在压测中记录延迟分位数。",
    "codeSnippet": "func BenchmarkEncode(b *testing.B) {\n    input := sampleRecord()\n    b.ReportAllocs()\n    b.ResetTimer()\n    for i := 0; i < b.N; i++ {\n        body, err := json.Marshal(input)\n        if err != nil { b.Fatal(err) }\n        encodedSink = body\n    }\n}",
    "painPoint": "平均耗时改善但尾延迟和失败率上升，用户仍然等待。",
    "workingPrinciple": [
      "固定输入、资源和成功率口径",
      "测量吞吐、分位延迟与分配",
      "改变单一因素并重复基准压测"
    ],
    "tradeoffsAndPitfalls": [
      "微基准需要线上负载验证",
      "无限并发会掩盖资源争用成本"
    ],
    "relatedIds": [
      "single-bottleneck",
      "pprof"
    ]
  },
  {
    "id": "high-availability",
    "domainId": "runtime-observability",
    "badge": "高可用",
    "oneLiner": "服务在故障中仍满足约定的可用目标。",
    "plainExplanation": "可用性通常根据成功请求比例或可服务时间衡量。冗余、隔离和恢复演练共同降低影响，单次响应快并不等于高可用。",
    "mechanicLink": "一个节点倒下仍有人接管职责，可用性的守护来自持续运作的整条战线。",
    "goPracticeTip": "Go 统计用户可感知的失败与超时，区分存活探针和就绪探针。",
    "codeSnippet": "func ready(w http.ResponseWriter) {\n    // 按用户可感知结果定义成功。\n    // 存活探针与就绪探针职责分开。\n    if !dependenciesReady() {\n        http.Error(w, \"unavailable\", http.StatusServiceUnavailable)\n        return\n    }\n    w.WriteHeader(http.StatusOK)\n}",
    "painPoint": "进程仍存活，用户请求却持续超时，探针显示一切正常。",
    "workingPrinciple": [
      "按用户可感知结果定义成功",
      "隔离故障并准备接管容量",
      "演练故障恢复并统计错误预算"
    ],
    "tradeoffsAndPitfalls": [
      "存活探针与就绪探针职责分开",
      "冗余需要覆盖共享依赖故障域"
    ],
    "relatedIds": [
      "spof",
      "failover"
    ]
  },
  {
    "id": "load-balancing",
    "domainId": "gateway-boundary",
    "badge": "负载均衡",
    "oneLiner": "把请求分配给有能力接收的后端。",
    "plainExplanation": "轮询、最少连接和一致性哈希适用场景不同，健康检查只提供部分信息。长连接、权重与慢节点会改变实际负载。",
    "mechanicLink": "把来袭连接分给有余力的节点，让承载与火力在整支队伍间展开。",
    "goPracticeTip": "Go 观察每个实例的连接数与延迟，摘流时停止分配新请求。",
    "codeSnippet": "func invoke(ctx context.Context, req Request) (Response, error) {\n    endpoint, err := picker.Pick(ctx)\n    if err != nil {\n        return Response{}, err\n    }\n    start := time.Now()\n    response, err := client.Call(ctx, endpoint, req)\n    picker.Observe(endpoint, time.Since(start), err)\n    return response, err\n}",
    "painPoint": "慢实例持续收到流量，长连接使负载严重偏斜。",
    "workingPrinciple": [
      "发现可接收请求的实例",
      "按权重或活动负载选择目标",
      "观测延迟并逐步摘除异常节点"
    ],
    "tradeoffsAndPitfalls": [
      "健康检查结果存在传播延迟",
      "长连接复用会改变请求分布"
    ],
    "relatedIds": [
      "service-discovery",
      "l4-lb"
    ]
  },
  {
    "id": "rate-limit",
    "domainId": "gateway-boundary",
    "badge": "限流",
    "oneLiner": "按时间和成本分配额度，守住服务接入容量。",
    "plainExplanation": "令牌桶允许受控突发，并发限制则约束同时执行的数量。拒绝规则应考虑调用成本和业务优先级，集群总额度需要协调。",
    "mechanicLink": "令牌桶在入口拦住超预算的洪流，为后排守住承载余量。",
    "goPracticeTip": "Go 等待令牌也响应 Context，拒绝时返回明确可识别的结果。",
    "codeSnippet": "func admit(ctx context.Context, req Request) error {\n    if err := ctx.Err(); err != nil {\n        return err\n    }\n    if !limiter.Allow() {\n        return ErrRateLimited\n    }\n    return execute(ctx, req)\n}",
    "painPoint": "瞬时请求超过下游容量，排队延迟引发更多重试。",
    "workingPrinciple": [
      "按接口成本与调用者分配额度",
      "令牌桶控制持续速率及突发",
      "拒绝时返回可识别状态并观测"
    ],
    "tradeoffsAndPitfalls": [
      "速率与同时执行数量分别限制",
      "多实例共享额度需要一致的分配策略"
    ],
    "relatedIds": [
      "concurrency-budget",
      "retry-backoff"
    ]
  },
  {
    "id": "circuit-breaker",
    "domainId": "gateway-boundary",
    "badge": "熔断",
    "oneLiner": "持续失败时暂时停止调用并受控探测恢复。",
    "plainExplanation": "熔断关注依赖的错误率和延迟，通常有关闭、打开与半开状态。恢复探测数量需要限制，防止流量一下涌回。",
    "mechanicLink": "熔断器切断故障调用，让危险目标暂时冻结在隔离区。",
    "goPracticeTip": "Go 按依赖隔离熔断状态，业务失败不要直接混入传输故障统计。",
    "codeSnippet": "func guarded(ctx context.Context) error {\n    if !breaker.Allow() {\n        return fallback(ctx)\n    }\n    callCtx, cancel := context.WithTimeout(ctx, dependencyBudget)\n    defer cancel()\n    err := call(callCtx)\n    breaker.Record(classifyTransportFailure(err))\n    return err\n}",
    "painPoint": "依赖持续失败，每个请求还要等满超时才结束。",
    "workingPrinciple": [
      "按依赖统计传输错误与延迟",
      "超过阈值时打开熔断拒绝调用",
      "半开阶段放少量探测确认恢复"
    ],
    "tradeoffsAndPitfalls": [
      "正常业务拒绝应单独统计",
      "恢复时放量太快可能再次压垮依赖"
    ],
    "relatedIds": [
      "degradation",
      "resource-isolation"
    ]
  },
  {
    "id": "degradation",
    "domainId": "gateway-boundary",
    "badge": "降级",
    "oneLiner": "按业务规则减少功能以保住核心能力。",
    "plainExplanation": "降级可以返回较旧的推荐或关闭非核心计算，简化结果需符合业务承诺。资金与权限判断应有严格规则，默认成功会掩盖错误。",
    "mechanicLink": "关闭非核心负载清出整片战场，把紧张的资源留给主链路。",
    "goPracticeTip": "Go 用明确结果类型表达降级来源和新鲜度，记录触发原因。",
    "codeSnippet": "func computeView(ctx context.Context) (Result, error) {\n    if overloaded() {\n        snapshot, ok := snapshots.FreshEnough(time.Now())\n        if !ok { return Result{}, ErrUnavailable }\n        return Result{Data: snapshot, Degraded: true}, nil\n    }\n    callCtx, cancel := context.WithTimeout(ctx, computeBudget)\n    defer cancel()\n    return compute(callCtx)\n}",
    "painPoint": "一个可选依赖变慢拖住整个响应，核心功能也随之不可用。",
    "workingPrinciple": [
      "在协议中定义必需与可选结果",
      "超出预算时选择已声明的简化来源",
      "标记新鲜度与原因并持续探测恢复"
    ],
    "tradeoffsAndPitfalls": [
      "权限与状态约束继续执行",
      "旧快照的有效期需要产品契约支持"
    ],
    "relatedIds": [
      "circuit-breaker",
      "bff-aggregation-hydration"
    ]
  },
  {
    "id": "failover",
    "domainId": "runtime-observability",
    "badge": "故障转移",
    "oneLiner": "隔离失效主节点，将流量与写入主权转给备用。",
    "plainExplanation": "切换包含故障检测、主权变更和客户端重连，可能出现未知写入结果。防止旧主继续写入需要租约或隔离令牌等机制。",
    "mechanicLink": "原守卫失去响应时，健康副本接过职责，流量随路由切向新的阵地。",
    "goPracticeTip": "Go 切换后的重试沿用原业务请求标识，先核实写入结果。",
    "codeSnippet": "func writeOnce(ctx context.Context, id string) (Receipt, error) {\n    result, err := primary.Write(ctx, id)\n    if errors.Is(err, ErrUnknownOutcome) {\n        // 同一操作键查询已持久化结果。\n        return authority.Lookup(ctx, id)\n    }\n    if err != nil { return Receipt{}, err }\n    return result, nil\n}",
    "painPoint": "新主接管后旧主仍写入，客户端重试产生重复记录。",
    "workingPrinciple": [
      "检测失效并经过仲裁确定新主",
      "隔离旧主并恢复可服务容量",
      "客户端重连后按原请求键核实写入"
    ],
    "tradeoffsAndPitfalls": [
      "超时代表结果未知",
      "切换速度受复制水位与数据恢复约束"
    ],
    "relatedIds": [
      "split-brain",
      "idempotency"
    ]
  },
  {
    "id": "resource-isolation",
    "domainId": "gateway-boundary",
    "badge": "资源隔离",
    "oneLiner": "让一个依赖耗尽预算时其他依赖仍可工作。",
    "plainExplanation": "独立连接池、并发额度和队列可限制故障扩散。隔离会占用额外资源，额度需结合关键链路优先级分配。",
    "mechanicLink": "舱壁关住失效依赖的连带冲击，为其他链路争取观察和反击的时间。",
    "goPracticeTip": "Go 对各依赖配置独立信号量，获取失败时及时退出。",
    "codeSnippet": "func isolated(ctx context.Context) error {\n    select {\n    case slots <- struct{}{}:\n        defer func() { <-slots }()\n    case <-ctx.Done():\n        return ctx.Err()\n    }\n    return dependency.Call(ctx)\n}",
    "painPoint": "一个慢依赖耗尽共享连接池，健康接口也开始失败。",
    "workingPrinciple": [
      "按依赖划分连接池和并发额度",
      "在额度内执行且等待响应取消",
      "额度耗尽及时拒绝并记录饱和度"
    ],
    "tradeoffsAndPitfalls": [
      "隔离池会增加预留资源成本",
      "共享CPU与内存仍需整体预算"
    ],
    "relatedIds": [
      "concurrency-budget",
      "circuit-breaker"
    ]
  },
  {
    "id": "load-shedding",
    "domainId": "architecture-governance",
    "badge": "削峰",
    "oneLiner": "把瞬时请求变成有界队列中的持续处理。",
    "plainExplanation": "队列吸收短时突发，长期输入超过消费能力仍会积压。需要明确队列容量、过期时间和拒绝策略。",
    "mechanicLink": "异步队列接住瞬时洪流，缓冲阀卸去爆发留给下一轮的压力。",
    "goPracticeTip": "Go 入队失败明确返回繁忙，消费者监控积压年龄并保证幂等。",
    "codeSnippet": "func enqueue(ctx context.Context, job Job) error {\n    if err := ctx.Err(); err != nil {\n        return err\n    }\n    select {\n    case jobs <- job:\n        return nil\n    default:\n        return ErrBusy\n    }\n}",
    "painPoint": "突发任务大量进入内存，无界队列最终耗尽堆空间。",
    "workingPrinciple": [
      "给队列设置容量与任务期限",
      "消费者用固定并发消化积压",
      "超限拒绝或进入可靠异步系统"
    ],
    "tradeoffsAndPitfalls": [
      "长期输入超过处理能力仍会积压",
      "入队成功和处理完成是不同确认点"
    ],
    "relatedIds": [
      "kafka",
      "traffic-spike"
    ]
  },
  {
    "id": "multi-active",
    "domainId": "runtime-observability",
    "badge": "异地多活",
    "oneLiner": "多个故障域同时提供服务并协同处理数据。",
    "plainExplanation": "异地部署能分散机房风险，却会增加跨地域延迟和一致性复杂度。可写范围、冲突解决与切换顺序都需要设计。",
    "mechanicLink": "双活穹顶跨故障域接住流量，护盾与接管节点共同稳住阵地。",
    "goPracticeTip": "Go 将业务路由与数据归属绑定，演练整个地域不可用时的行为。",
    "codeSnippet": "func writeOwned(ctx context.Context, cmd Command) error {\n    route, err := ownership.Resolve(ctx, cmd.Key)\n    if err != nil {\n        return err\n    }\n    if route.Region != localRegion {\n        return regions.Forward(ctx, route.Region, cmd)\n    }\n    return store.WriteFenced(ctx, route.Epoch, cmd)\n}",
    "painPoint": "整个地域不可用，其他地域缺少数据主权或接管容量。",
    "workingPrinciple": [
      "定义记录所属地域与写入规则",
      "跨地域复制并观测延迟",
      "演练流量切换、旧主隔离及冲突修复"
    ],
    "tradeoffsAndPitfalls": [
      "双地域写入会增加一致性复杂度",
      "冗余必须覆盖真实故障域"
    ],
    "relatedIds": [
      "split-brain",
      "backup"
    ]
  },
  {
    "id": "traffic-spike",
    "domainId": "runtime-observability",
    "badge": "瞬时洪峰",
    "oneLiner": "短时间流量增长会先压满排队与连接。",
    "plainExplanation": "平均请求量掩盖秒级突发，扩容也需要启动时间。预热、限流、排队与降级需共同守住下游容量。",
    "mechanicLink": "瞬时洪峰抢占处理能力，如疾冲而来的高压突击队。",
    "goPracticeTip": "Go 为请求设置总截止时间，超时任务及时离开队列。",
    "codeSnippet": "func consume(ctx context.Context, queue <-chan Job) error {\n    select {\n    case job, ok := <-queue:\n        if !ok { return nil }\n        if time.Now().After(job.Deadline) { return ErrExpired }\n        return run(ctx, job)\n    case <-ctx.Done():\n        return ctx.Err()\n    }\n}",
    "painPoint": "秒级突发远高于平均流量，扩容尚未就绪队列已经堆满。",
    "workingPrinciple": [
      "按峰值窗口测量请求成本",
      "提前预热并设置入口与队列预算",
      "对过期任务取消执行并逐步恢复"
    ],
    "tradeoffsAndPitfalls": [
      "扩容启动耗时需要计入容量计划",
      "多层重试会进一步放大突发"
    ],
    "relatedIds": [
      "warm-pool",
      "rate-limit"
    ]
  },
  {
    "id": "tracing",
    "domainId": "runtime-observability",
    "badge": "全链路追踪",
    "oneLiner": "用关联的 Span 还原跨服务耗时与错误。",
    "plainExplanation": "追踪记录调用关系和时间，采样会让部分请求缺少细节。OpenTelemetry 提供通用埋点与传播方式，需限制属性中的敏感数据。",
    "mechanicLink": "串起沿途调用与耗时，迷雾中的故障线索便化作手中情报。",
    "goPracticeTip": "Go 跨 RPC 传播 Context，结束 Span 并记录错误状态。",
    "codeSnippet": "func loadTraced(ctx context.Context) (any, error) {\n    ctx, span := tracer.Start(ctx, \"load\")\n    defer span.End()\n    v, err := load(ctx)\n    if err != nil {\n        span.RecordError(err)\n    }\n    return v, err\n}",
    "painPoint": "接口总耗时很高，却无法定位是排队还是某段依赖调用。",
    "workingPrinciple": [
      "入口创建或校验追踪上下文",
      "跨服务传播并记录子调用Span",
      "结束Span后关联错误与耗时"
    ],
    "tradeoffsAndPitfalls": [
      "采样会丢失部分细节",
      "属性中避免敏感数据和高基数内容"
    ],
    "relatedIds": [
      "logid",
      "metrics"
    ]
  },
  {
    "id": "logid",
    "domainId": "runtime-observability",
    "badge": "LogID",
    "oneLiner": "关联日志标识帮助查找同一次请求的记录。",
    "plainExplanation": "关联 ID 沿调用与异步任务传播，可与 TraceID 建立对应关系。它用于观测，身份认证应依赖可信凭据。",
    "mechanicLink": "同一请求的沿途记录汇入溯源镜，帮助你在开局找到行动线索。",
    "goPracticeTip": "Go 使用结构化日志字段，校验外部关联 ID 长度并过滤换行。",
    "codeSnippet": "func requestLog(ctx context.Context, raw string) error {\n    if len(raw) > 128 || strings.ContainsAny(raw, \"\\r\\n\") {\n        return ErrInvalidRequestID\n    }\n    logger := slog.Default().With(\"request_id\", raw)\n    logger.InfoContext(ctx, \"request accepted\")\n    err := handle(ctx)\n    if err != nil { logger.ErrorContext(ctx, \"request failed\", \"error\", err) }\n    return err\n}",
    "painPoint": "同一请求跨多个服务留下日志，排障时难以关联。",
    "workingPrinciple": [
      "入口校验或生成关联标识",
      "写入Context并跨异步边界显式传播",
      "结构化日志以统一字段记录"
    ],
    "tradeoffsAndPitfalls": [
      "关联标识承担观测职责",
      "外部标识需限制长度并过滤换行"
    ],
    "relatedIds": [
      "tracing",
      "dirty-request"
    ]
  },
  {
    "id": "metrics",
    "domainId": "runtime-observability",
    "badge": "指标观测",
    "oneLiner": "聚合信号揭示负载、错误与延迟趋势。",
    "plainExplanation": "Prometheus 常用于采集时序指标，直方图帮助观察延迟分布。用户 ID 等高基数字段会产生大量序列，应留在受控日志中。",
    "mechanicLink": "观测仪汇总负载、错误与延迟，曲线的变化指引下一轮调兵。",
    "goPracticeTip": "Go 只用有限状态作为标签，把错误类别与请求总量一起统计。",
    "codeSnippet": "func measured(ctx context.Context) error {\n    start := time.Now()\n    err := handle(ctx)\n    elapsed := time.Since(start)\n    class := errorClass(err)\n    requestTotal.WithLabelValues(class).Inc()\n    latencySeconds.Observe(elapsed.Seconds())\n    return err\n}",
    "painPoint": "只有日志缺少全局趋势，故障发生后才发现错误率持续上升。",
    "workingPrinciple": [
      "按接口和结果类别统计请求",
      "用直方图记录延迟分布",
      "用窗口比率与容量阈值配置告警"
    ],
    "tradeoffsAndPitfalls": [
      "用户标识会产生高基数序列",
      "平均延迟容易掩盖长尾"
    ],
    "relatedIds": [
      "tracing",
      "high-availability"
    ]
  },
  {
    "id": "warm-pool",
    "domainId": "runtime-observability",
    "badge": "容器弹性预热池",
    "oneLiner": "提前准备就绪容量以缩短扩容等待。",
    "plainExplanation": "拉取镜像、初始化和建立连接都需要时间，预热能减少其中部分等待。预热也消耗资源，并需要在空闲成本与突发容量之间权衡。",
    "mechanicLink": "就绪实例提前蓄在池中，开战便能释放预热好的资源。",
    "goPracticeTip": "Go 分批预热数据库连接，启动时设置下游并发上限。",
    "codeSnippet": "func warm(ctx context.Context, db *sql.DB, count int) error {\n    connections := make([]*sql.Conn, 0, count)\n    defer func() { for _, conn := range connections { conn.Close() } }()\n    for i := 0; i < count; i++ {\n        conn, err := db.Conn(ctx)\n        if err != nil { return err }\n        connections = append(connections, conn)\n        if err := conn.PingContext(ctx); err != nil { return err }\n    }\n    return nil\n}",
    "painPoint": "突发时新实例还在拉镜像、建连接，扩容期间大量请求失败。",
    "workingPrinciple": [
      "提前准备已初始化的实例",
      "有界预热连接和必要数据",
      "依赖就绪后开放流量并测量首请求"
    ],
    "tradeoffsAndPitfalls": [
      "闲置容量需要成本预算",
      "同时预热大量实例可能压垮数据库"
    ],
    "relatedIds": [
      "deployment",
      "traffic-spike"
    ]
  },
  {
    "id": "relational-db",
    "domainId": "storage-query",
    "badge": "关系型数据库",
    "oneLiner": "表、约束和事务共同维护结构化数据。",
    "plainExplanation": "关系型数据库以表表达实体与关联，唯一约束与外键等保护数据规则。事务隔离级别影响并发读写看到的结果。",
    "mechanicLink": "表关系与事务约束把补给清单连成一体，一次交付按共同规则完成。",
    "goPracticeTip": "Go 将必须原子完成的写入放入同一事务，仍检查约束失败。",
    "codeSnippet": "func apply(ctx context.Context) error {\n    tx, err := db.BeginTx(ctx, nil)\n    if err != nil {\n        return err\n    }\n    defer tx.Rollback()\n    return applyAndCommit(ctx, tx)\n}",
    "painPoint": "多个关联写入部分成功，数据之间出现无法解释的差异。",
    "workingPrinciple": [
      "用表和约束表达实体关系",
      "把同一原子操作放入事务",
      "检查提交结果并按隔离级别处理竞争"
    ],
    "tradeoffsAndPitfalls": [
      "唯一约束仍需覆盖竞争路径",
      "跨库操作需要独立一致性协议"
    ],
    "relatedIds": [
      "acid",
      "mysql"
    ]
  },
  {
    "id": "nosql",
    "domainId": "storage-query",
    "badge": "NoSQL",
    "oneLiner": "围绕访问模式选择键值、文档或宽列存储。",
    "plainExplanation": "文档、键值和宽列存储具有不同查询和一致性能力。选型需从访问模式、容量与更新约束出发，不能只看类别名称。",
    "mechanicLink": "不同形态的数据各选合适的存储阵位，让查询沿最顺手的路径取得情报。",
    "goPracticeTip": "Go 用接口表达所需的条件写或分页能力，避免假设每种存储都有事务。",
    "codeSnippet": "func scan(ctx context.Context, cursor string, limit int) error {\n    // 先列出键访问、扫描及条件写模式。\n    // 文档与键值存储能力各异。\n    page, next, err := store.Scan(ctx, cursor, limit)\n    if err != nil {\n        return err\n    }\n    return consumePage(page, next)\n}",
    "painPoint": "存储类型选错后，范围查询和条件更新无法满足接口需求。",
    "workingPrinciple": [
      "先列出键访问、扫描及条件写模式",
      "确认具体存储的一致性与事务契约",
      "用真实数据验证索引和容量"
    ],
    "tradeoffsAndPitfalls": [
      "文档与键值存储能力各异",
      "应用需要承担缺失的约束与迁移成本"
    ],
    "relatedIds": [
      "distributed-kv",
      "relational-db"
    ]
  },
  {
    "id": "mysql",
    "domainId": "storage-query",
    "badge": "MySQL",
    "oneLiner": "常用关系型数据库，存储引擎决定部分行为。",
    "plainExplanation": "MySQL 支持 SQL 与多种存储引擎，InnoDB 提供事务和行锁等能力。执行计划、隔离级别和索引共同影响读写行为。",
    "mechanicLink": "索引加快情报定位，事务守住整批操作的边界，主从复制支撑后方接力。",
    "goPracticeTip": "Go 配置连接池上下限并使用参数化查询，避免拼接用户输入。",
    "codeSnippet": "func nameByID(ctx context.Context, id int64) (string, error) {\n    queryCtx, cancel := context.WithTimeout(ctx, 100*time.Millisecond)\n    defer cancel()\n    row := db.QueryRowContext(queryCtx,\n        \"SELECT name FROM records WHERE id = ?\", id)\n    var name string\n    if err := row.Scan(&name); err != nil { return \"\", err }\n    return name, nil\n}",
    "painPoint": "连接池积压、SQL注入或长事务导致请求延迟和数据风险。",
    "workingPrinciple": [
      "参数化执行语句",
      "在事务内完成约束写入",
      "结合执行计划与池等待调优"
    ],
    "tradeoffsAndPitfalls": [
      "连接数受数据库容量限制",
      "增加索引同时增加写入成本"
    ],
    "relatedIds": [
      "db-index",
      "acid"
    ]
  },
  {
    "id": "elasticsearch",
    "domainId": "storage-query",
    "badge": "Elasticsearch 倒排索引",
    "oneLiner": "从词项定位文档，适合搜索与聚合。",
    "plainExplanation": "倒排索引记录词项对应的文档，刷新使写入逐步可被搜索到。搜索副本与业务数据库之间通常需要同步和重建策略。",
    "mechanicLink": "沿词项直达候选文档，倒排星图让开战前的情报先到一步。",
    "goPracticeTip": "Go 搜索结果回到主存储校验权限和关键状态，监控同步延迟。",
    "codeSnippet": "func searchVisible(ctx context.Context, query string) ([]Row, error) {\n    // 分词建立词项到文档的倒排表。\n    // 刷新和同步都引入延迟。\n    hits, err := search(ctx, query)\n    if err != nil {\n        return nil, err\n    }\n    return authorizedRows(ctx, hits)\n}",
    "painPoint": "全文搜索直接扫描事实表，昂贵匹配拖慢在线写入。",
    "workingPrinciple": [
      "分词建立词项到文档的倒排表",
      "变更同步后刷新可查询视图",
      "查询候选再校验权限与关键状态"
    ],
    "tradeoffsAndPitfalls": [
      "刷新和同步都引入延迟",
      "映射变化常需要重建索引"
    ],
    "relatedIds": [
      "data-heterogeneity",
      "covering-index"
    ]
  },
  {
    "id": "db-index",
    "domainId": "storage-query",
    "badge": "数据库索引",
    "oneLiner": "额外的数据结构降低定位记录的成本。",
    "plainExplanation": "索引可以缩小扫描范围，但维护索引会增加写入与存储成本。是否生效取决于过滤条件、排序和优化器选择。",
    "mechanicLink": "额外建立的索引像情报目录，沿键定位目标便能省去逐行搜寻。",
    "goPracticeTip": "Go 根据真实查询形态评估执行计划，索引增加后测量写入延迟。",
    "codeSnippet": "func loadIDs(ctx context.Context, uid int64) error {\n    rows, err := db.QueryContext(ctx, \"SELECT id FROM orders WHERE user_id = ?\", uid)\n    if err != nil {\n        return err\n    }\n    defer rows.Close()\n    return readIDs(rows)\n}",
    "painPoint": "过滤少量记录却扫描海量数据，数据库CPU和IO持续升高。",
    "workingPrinciple": [
      "根据过滤与排序选择索引",
      "用执行计划核对扫描路径",
      "比较扫描行数、耗时和写入开销"
    ],
    "tradeoffsAndPitfalls": [
      "低选择性条件可能仍选择全扫",
      "索引越多写放大越明显"
    ],
    "relatedIds": [
      "composite-index",
      "full-scan"
    ]
  },
  {
    "id": "clustered-index",
    "domainId": "storage-query",
    "badge": "聚簇索引",
    "oneLiner": "按主键组织数据页，二级索引记录主键作为行定位。",
    "plainExplanation": "InnoDB 通常按主键组织聚簇索引，二级索引携带主键值。主键过大会增加二级索引体积，随机写也可能影响页面局部性。",
    "mechanicLink": "晶柱按主键串起行数据，为友方节点铺出更稳更快的访问主干。",
    "goPracticeTip": "Go 选择主键时权衡全局唯一与写入局部性，避免随意变更主键。",
    "codeSnippet": "func insert(ctx context.Context, id int64, name string) error {\n    // 单调且紧凑的主键改善插入局部性。\n    if id <= 0 {\n        return ErrInvalidID\n    }\n    _, err := db.ExecContext(ctx,\n        \"INSERT INTO records(id, name) VALUES (?, ?)\", id, name)\n    return err\n}",
    "painPoint": "随机且过宽的主键使页面分裂和二级索引体积不断增加。",
    "workingPrinciple": [
      "按主键组织数据页",
      "二级索引记录主键作为行定位",
      "选择主键时比较局部性与全局唯一性"
    ],
    "tradeoffsAndPitfalls": [
      "二级索引会重复保存主键",
      "变更聚簇键需要重排数据"
    ],
    "relatedIds": [
      "index-lookup",
      "composite-index"
    ]
  },
  {
    "id": "composite-index",
    "domainId": "storage-query",
    "badge": "联合索引",
    "oneLiner": "多个列按指定顺序组成同一索引。",
    "plainExplanation": "联合索引通常遵循最左前缀的使用方式，范围条件和排序会影响可用部分。列顺序需结合筛选与排序，而非只按单列区分度排序。",
    "mechanicLink": "多列按顺序排成线索链，从前缀条件逐步缩小目标所在的位置。",
    "goPracticeTip": "Go 以实际 SQL 的过滤、排序和分页条件核对索引。",
    "codeSnippet": "func list(ctx context.Context, uid int64, state string) error {\n    rows, err := db.QueryContext(ctx,\n        \"SELECT id FROM orders WHERE user_id = ? AND state = ? ORDER BY id LIMIT 20\", uid, state)\n    if err != nil {\n        return err\n    }\n    defer rows.Close()\n    return consumeRows(rows)\n}",
    "painPoint": "每个字段都有单列索引，组合筛选与排序仍然很慢。",
    "workingPrinciple": [
      "按查询过滤前缀排列索引列",
      "核对范围条件后可利用的部分",
      "用执行计划确认排序和扫描量"
    ],
    "tradeoffsAndPitfalls": [
      "最左前缀决定常见访问路径",
      "额外宽列会增加写入及缓存成本"
    ],
    "relatedIds": [
      "covering-index",
      "db-index"
    ]
  },
  {
    "id": "index-lookup",
    "domainId": "storage-query",
    "badge": "回表",
    "oneLiner": "通过二级索引得到主键后再取完整行。",
    "plainExplanation": "二级索引不包含全部查询列时，InnoDB 需要访问聚簇索引获取行数据。扫描大量二级索引记录会放大随机读取成本。",
    "mechanicLink": "二级索引先交出主键坐标，书吏还要回到主干晶柱取齐完整情报。",
    "goPracticeTip": "Go 避免无目的 SELECT *，只取业务需要的列并测量执行计划。",
    "codeSnippet": "func payload(ctx context.Context, key string) ([]byte, error) {\n    queryCtx, cancel := context.WithTimeout(ctx, queryBudget)\n    defer cancel()\n    row := db.QueryRowContext(queryCtx,\n        \"SELECT payload FROM records WHERE lookup_key=?\", key)\n    var body []byte\n    if err := row.Scan(&body); err != nil { return nil, err }\n    return body, nil\n}",
    "painPoint": "二级索引命中很多行，每行还要随机读取完整记录。",
    "workingPrinciple": [
      "二级索引找出匹配主键",
      "按主键访问聚簇索引",
      "测量回表次数并缩减返回列"
    ],
    "tradeoffsAndPitfalls": [
      "分页偏移过大会放大读取",
      "覆盖索引要权衡宽度和维护成本"
    ],
    "relatedIds": [
      "clustered-index",
      "covering-index"
    ]
  },
  {
    "id": "covering-index",
    "domainId": "storage-query",
    "badge": "覆盖索引",
    "oneLiner": "确认过滤与投影所需字段，让索引覆盖这些字段。",
    "plainExplanation": "覆盖索引可减少回表，但把大字段加入索引会增加维护负担。覆盖能力取决于本次查询选择的列与实际索引。",
    "mechanicLink": "所需列已齐备于索引之中，书吏免去回表，入场便递上情报。",
    "goPracticeTip": "Go 只选择列表所需字段，优化前后比较扫描行数。",
    "codeSnippet": "func listCovered(ctx context.Context, uid int64) error {\n    rows, err := db.QueryContext(ctx,\n        \"SELECT user_id, id FROM orders WHERE user_id = ?\", uid)\n    if err != nil {\n        return err\n    }\n    defer rows.Close()\n    return consumeRows(rows)\n}",
    "painPoint": "列表只取少数列，却为了读取整行产生大量随机IO。",
    "workingPrinciple": [
      "确认过滤与投影所需字段",
      "让索引覆盖这些字段",
      "执行计划核实直接从索引返回"
    ],
    "tradeoffsAndPitfalls": [
      "覆盖关系取决于具体查询",
      "大字段放入索引会增加写入和存储"
    ],
    "relatedIds": [
      "index-lookup",
      "composite-index"
    ]
  },
  {
    "id": "full-scan",
    "domainId": "storage-query",
    "badge": "全表扫描",
    "oneLiner": "需要遍历大量记录才能筛出结果。",
    "plainExplanation": "缺少合适索引或过滤范围太大可能触发全表扫描，小表扫描也可能合理。需结合扫描量、返回量与执行时间判断影响。",
    "mechanicLink": "缺少合适索引就得逐行翻查，搜寻整片战场会占去大量行动时间。",
    "goPracticeTip": "Go 为大查询设置截止时间，批处理采用可恢复分页。",
    "codeSnippet": "func page(ctx context.Context, lastID int64, limit int) error {\n    queryCtx, cancel := context.WithTimeout(ctx, scanBudget)\n    defer cancel()\n    rows, err := db.QueryContext(queryCtx,\n        \"SELECT id FROM records WHERE id>? ORDER BY id LIMIT ?\", lastID, limit)\n    if err != nil { return err }\n    defer rows.Close()\n    return consumeRows(rows)\n}",
    "painPoint": "一条大查询持续扫描整表，占住连接并拖慢其他请求。",
    "workingPrinciple": [
      "查看计划与扫描返回行数",
      "判断过滤范围是否适合索引",
      "大批处理按稳定主键分段并保存进度"
    ],
    "tradeoffsAndPitfalls": [
      "小表或大范围扫描也可能合理",
      "仅增加超时无法减少扫描成本"
    ],
    "relatedIds": [
      "slow-query",
      "db-index"
    ]
  },
  {
    "id": "rds",
    "domainId": "storage-query",
    "badge": "主从复制",
    "oneLiner": "把主库变更传到副本以支持读取和恢复。",
    "plainExplanation": "主库记录变更，副本接收并应用后可承担读请求。异步复制存在延迟，误删除也可能被同步，因此仍需独立备份。",
    "mechanicLink": "变更日志连起主从双塔，副本分担读取，为阵地补回可用性。",
    "goPracticeTip": "Go 写后立即读走满足一致性要求的路径，故障切换时处理未知事务结果。",
    "codeSnippet": "func load(ctx context.Context, id int64, requireFreshRead bool) error {\n    // 主库提交并记录变更日志。\n    // 异步复制存在延迟窗口。\n    if requireFreshRead {\n        return primary.QueryRowContext(ctx, query, id).Scan(&value)\n    }\n    return replica.QueryRowContext(ctx, query, id).Scan(&value)\n}",
    "painPoint": "刚写入的数据在读副本上查不到，接口误判为写入失败。",
    "workingPrinciple": [
      "主库提交并记录变更日志",
      "副本拉取应用日志承担读请求",
      "按新鲜度要求路由关键读取"
    ],
    "tradeoffsAndPitfalls": [
      "异步复制存在延迟窗口",
      "误删会同步到副本，仍需独立备份"
    ],
    "relatedIds": [
      "read-write-split",
      "backup"
    ]
  },
  {
    "id": "read-write-split",
    "domainId": "storage-query",
    "badge": "读写分离",
    "oneLiner": "写主库，允许滞后的读请求分配给副本。",
    "plainExplanation": "读写分离缓解读取压力，无法直接扩展主库写入能力。事务内读写和写后立即读需要固定路由。",
    "mechanicLink": "写入交给主库确认，允许延迟的读取分给副本，让双塔各守一条补给线。",
    "goPracticeTip": "Go 在数据访问层显式表达一致性要求，避免按 SQL 首词简单分类。",
    "codeSnippet": "func read(ctx context.Context, id int64, consistency Consistency) (Row, error) {\n    // 区分写后读与容忍延迟的查询。\n    // 读写分离提升读容量。\n    target := replica\n    if consistency == ReadAfterWrite {\n        target = primary\n    }\n    return queryByID(ctx, target, id)\n}",
    "painPoint": "所有查询集中到主库，但随意分到副本又产生过期读取。",
    "workingPrinciple": [
      "区分写后读与容忍延迟的查询",
      "事务内固定同一后端",
      "按复制延迟选择读取目标"
    ],
    "tradeoffsAndPitfalls": [
      "读写分离提升读容量",
      "事务语义需要完整路由契约"
    ],
    "relatedIds": [
      "rds",
      "dbproxy"
    ]
  },
  {
    "id": "dbproxy",
    "domainId": "storage-query",
    "badge": "DBProxy 智能路由",
    "oneLiner": "代理统一管理连接与数据库路由。",
    "plainExplanation": "数据库代理可承担连接复用、分库路由或读写分离，能力取决于具体实现。事务粘连、会话状态和故障切换仍需验证。",
    "mechanicLink": "导引仪选出数据库访问路径，让突击节点把力量集中在有效目标上。",
    "goPracticeTip": "Go 确认事务期间固定后端，设置连接有效期并监控代理排队。",
    "codeSnippet": "func configurePool(db *sql.DB) {\n    db.SetMaxOpenConns(32)\n    db.SetMaxIdleConns(8)\n    db.SetConnMaxLifetime(5 * time.Minute)\n    db.SetConnMaxIdleTime(time.Minute)\n    stats := db.Stats()\n    observeWaitCount(stats.WaitCount)\n    observeWaitDuration(stats.WaitDuration)\n}",
    "painPoint": "应用直接维护众多数据库地址，分片扩容和切换容易路由错误。",
    "workingPrinciple": [
      "代理解析受控路由规则",
      "事务期间固定后端连接",
      "监控代理排队与后端容量"
    ],
    "tradeoffsAndPitfalls": [
      "会话变量可能影响连接复用",
      "代理自身也需要冗余与故障演练"
    ],
    "relatedIds": [
      "horizontal-sharding",
      "read-write-split"
    ]
  },
  {
    "id": "vertical-split",
    "domainId": "storage-query",
    "badge": "垂直分库",
    "oneLiner": "按业务边界拆分不同表或字段集合。",
    "plainExplanation": "把账户与对象等业务拆到不同库可降低耦合，但跨库联表和事务更复杂。它不会自动减少单张大表内部的数据量。",
    "mechanicLink": "按业务职责拆开补给仓库，各自的负载与变更便有独立阵地。",
    "goPracticeTip": "Go 先明确各服务的数据所有权，跨域查询通过稳定接口聚合。",
    "codeSnippet": "func aggregate(ctx context.Context, id int64) (any, error) {\n    // 按数据职责划分独立存储。\n    // 跨库联表需要改写读取路径。\n    account, err := accounts.Get(ctx, id)\n    if err != nil {\n        return nil, err\n    }\n    return enrichWithOrders(ctx, account)\n}",
    "painPoint": "多个领域争用同一库，表结构变更与权限边界互相牵制。",
    "workingPrinciple": [
      "按数据职责划分独立存储",
      "由所属服务封装稳定访问接口",
      "跨域读取通过聚合组合结果"
    ],
    "tradeoffsAndPitfalls": [
      "跨库联表需要改写读取路径",
      "跨库事务成本高于本地事务"
    ],
    "relatedIds": [
      "horizontal-sharding",
      "bff-aggregation-hydration"
    ]
  },
  {
    "id": "horizontal-table",
    "domainId": "storage-query",
    "badge": "水平分表",
    "oneLiner": "用稳定键计算分表编号，从受控表名集合选择目标。",
    "plainExplanation": "记录结构相似而按规则分散，单表索引和维护成本下降。若仍在同一个实例，实例写入和磁盘容量仍有限。",
    "mechanicLink": "同类记录按行分散到不同表，分片键指引请求前往自己的分队。",
    "goPracticeTip": "Go 只从受控规则生成表名，用户输入仅作为查询参数。",
    "codeSnippet": "func queryShard(ctx context.Context, key string) error {\n    shard := stableHash(key) % uint64(len(tables))\n    table := tables[shard]\n    // tables来自启动时校验的固定表名集合。\n    query := fmt.Sprintf(\"SELECT id FROM %s WHERE owner_key=?\", table)\n    queryCtx, cancel := context.WithTimeout(ctx, queryBudget)\n    defer cancel()\n    rows, err := db.QueryContext(queryCtx, query, key)\n    if err != nil { return err }\n    defer rows.Close()\n    return consumeRows(rows)\n}",
    "painPoint": "单表索引和维护成本不断增长，归档操作影响在线查询。",
    "workingPrinciple": [
      "用稳定键计算分表编号",
      "从受控表名集合选择目标",
      "为查询和归档保存路由规则"
    ],
    "tradeoffsAndPitfalls": [
      "同实例分表仍共享IO容量",
      "跨表分页需要全局排序策略"
    ],
    "relatedIds": [
      "sharding-key",
      "horizontal-sharding"
    ]
  },
  {
    "id": "horizontal-sharding",
    "domainId": "storage-query",
    "badge": "水平分库分表",
    "oneLiner": "按行把数据与负载分散到多个数据库分片。",
    "plainExplanation": "分片扩展容量，也引入跨片事务、聚合与迁移问题。路由规则必须稳定，扩容时要处理新旧分片共存。",
    "mechanicLink": "数据按分片键散开，裂变出的新节点接过另一份战场负载。",
    "goPracticeTip": "Go 将分片路由集中管理，迁移期间用版本标识与校验任务验证完整性。",
    "codeSnippet": "func loadSharded(ctx context.Context, uid int64) (any, error) {\n    // 用分片键定位物理实例。\n    // 跨片事务与聚合更复杂。\n    shard, err := router.Resolve(ctx, uid)\n    if err != nil {\n        return nil, err\n    }\n    return shard.Load(ctx, uid)\n}",
    "painPoint": "单实例容量与吞吐达到上限，继续扩大单表收益有限。",
    "workingPrinciple": [
      "用分片键定位物理实例",
      "迁移时明确新旧规则与版本",
      "校验数据后逐步切换路由"
    ],
    "tradeoffsAndPitfalls": [
      "跨片事务与聚合更复杂",
      "不均匀键仍会形成热点"
    ],
    "relatedIds": [
      "sharding-key",
      "distributed-kv"
    ]
  },
  {
    "id": "sharding-key",
    "domainId": "storage-query",
    "badge": "分片键",
    "oneLiner": "用稳定路由键平衡数据分布与查询局部性。",
    "plainExplanation": "良好分片键兼顾均匀分布和常见查询局部性，单个超大租户仍可能形成热分片。更改分片键往往涉及数据迁移。",
    "mechanicLink": "分片键决定每条记录归属哪处阵位，选得均匀才能把压力分散开。",
    "goPracticeTip": "Go 路由前验证分片键存在，监控每片请求量与最大租户比例。",
    "codeSnippet": "func routeWrite(ctx context.Context, uid string, row Row) error {\n    // 统计键分布与主要查询条件。\n    // 散列均匀和查询局部性需要取舍。\n    if uid == \"\" {\n        return ErrMissingShardKey\n    }\n    partition := stableHash(uid) % shardCount\n    return shards[partition].Write(ctx, row)\n}",
    "painPoint": "少数大租户集中到一个分片，扩容其他分片也无法缓解。",
    "workingPrinciple": [
      "统计键分布与主要查询条件",
      "选择稳定且均匀的路由维度",
      "持续监控片间偏斜并准备迁移"
    ],
    "tradeoffsAndPitfalls": [
      "散列均匀和查询局部性需要取舍",
      "更改路由规则需要数据迁移"
    ],
    "relatedIds": [
      "hot-key",
      "horizontal-table"
    ]
  },
  {
    "id": "data-heterogeneity",
    "domainId": "storage-query",
    "badge": "数据异构多存储",
    "oneLiner": "同一业务数据以不同模型服务不同查询。",
    "plainExplanation": "数据库保存事实，搜索引擎和缓存提供专用读取模型。同步链路会延迟或失败，需要重放、版本比较与全量重建能力。",
    "mechanicLink": "异构魔方转向适合当前查询的存储切面，让一个节点获得更合手的力量。",
    "goPracticeTip": "Go 消费变更时按版本条件更新，删除也作为可重放事件处理。",
    "codeSnippet": "func project(ctx context.Context, event Event) error {\n    if event.Version <= storedVersion {\n        return nil\n    }\n    if err := applyProjection(ctx, event); err != nil {\n        return err\n    }\n    return saveCheckpoint(ctx, event.Offset)\n}",
    "painPoint": "同一数据在搜索和缓存中版本不同，更新重放覆盖了新值。",
    "workingPrinciple": [
      "事实源提交后产生版本化变更",
      "投影按更高版本条件应用",
      "原子推进消费进度并支持全量重建"
    ],
    "tradeoffsAndPitfalls": [
      "删除也需要带版本墓碑",
      "快照与增量衔接要避免缺口"
    ],
    "relatedIds": [
      "bc-db-isolation-cdc",
      "eventual-consistency"
    ]
  },
  {
    "id": "distributed-kv",
    "domainId": "storage-query",
    "badge": "分布式 KV",
    "oneLiner": "按键分片并通过副本提供扩展与容错。",
    "plainExplanation": "键值存储适合明确键访问，范围查询与事务能力因实现而异。副本一致性、热分片与重平衡决定实际表现。",
    "mechanicLink": "分片防爆盾在前排吸收热点写入冲击，过载炸裂的泄压脉冲横扫敌阵。",
    "goPracticeTip": "Go 根据一致性契约选择读写方式，为超时与冲突设计业务结果。",
    "codeSnippet": "func modify(ctx context.Context, key string) error {\n    // 按键分区并复制到多个节点。\n    // 热键仍可能压满单分片。\n    v, version, err := kv.Get(ctx, key)\n    if err != nil {\n        return err\n    }\n    return kv.CompareAndSwap(ctx, key, version, transform(v))\n}",
    "painPoint": "单机键值容量不足，节点故障时读写结果又难以预测。",
    "workingPrinciple": [
      "按键分区并复制到多个节点",
      "按存储契约选择读写一致性",
      "用版本条件写处理竞争"
    ],
    "tradeoffsAndPitfalls": [
      "热键仍可能压满单分片",
      "范围查询与事务能力依实现而定"
    ],
    "relatedIds": [
      "sharding-key",
      "strong-consistency"
    ]
  },
  {
    "id": "backup",
    "domainId": "storage-query",
    "badge": "数据备份",
    "oneLiner": "保存可独立恢复的历史数据副本。",
    "plainExplanation": "复制提升在线服务连续性，备份则保留历史恢复点。备份需要配套日志和恢复演练，单纯文件存在不足以证明可恢复。",
    "mechanicLink": "把历史补给清单另存一份，阵地受损后便能沿恢复点重建。",
    "goPracticeTip": "Go 恢复工具校验校验和与记录数，在隔离环境执行恢复演练。",
    "codeSnippet": "func verifyRestore(ctx context.Context, snapshot string) error {\n    if err := verifyChecksum(snapshot); err != nil {\n        return err\n    }\n    if err := restoreToSandbox(ctx, snapshot); err != nil {\n        return err\n    }\n    return validateRestoredRows(ctx)\n}",
    "painPoint": "误删除同步到所有副本，在线冗余无法恢复历史数据。",
    "workingPrinciple": [
      "定期生成一致性快照和日志",
      "离线校验完整性并隔离保存",
      "按恢复点重放并核对数据"
    ],
    "tradeoffsAndPitfalls": [
      "备份频率决定可接受丢失窗口",
      "文件存在需通过恢复演练验证"
    ],
    "relatedIds": [
      "rds",
      "failover"
    ]
  },
  {
    "id": "concurrency-parallelism",
    "domainId": "concurrency-consistency",
    "badge": "并发与并行",
    "oneLiner": "并发组织多个任务，并行在同一时刻执行多个任务。",
    "plainExplanation": "单核也可交替推进并发任务，并行度受 CPU 与运行时配置影响。更多 Goroutine 不一定增加吞吐，还会带来调度与资源成本。",
    "mechanicLink": "并发让多路任务交替推进，并行让多份执行资源同时行动，调度与火力各有来源。",
    "goPracticeTip": "Go 把任务数量和同时执行数量分开设置，压测后选择预算。",
    "codeSnippet": "func startWorkers(ctx context.Context, workers, cpuBudget int) {\n    // 区分任务并发数与CPU并行度。\n    // 阻塞等待可重叠但仍占用资源。\n    runtime.GOMAXPROCS(cpuBudget)\n    for i := 0; i < workers; i++ {\n        go runWorker(ctx, jobs)\n    }\n}",
    "painPoint": "启动更多协程后吞吐下降，调度与依赖争用不断增加。",
    "workingPrinciple": [
      "区分任务并发数与CPU并行度",
      "按瓶颈配置运行资源",
      "限制同时访问外部依赖的任务数"
    ],
    "tradeoffsAndPitfalls": [
      "阻塞等待可重叠但仍占用资源",
      "GOMAXPROCS与工作池分别控制不同层次"
    ],
    "relatedIds": [
      "gmp",
      "concurrency-budget"
    ]
  },
  {
    "id": "race-condition",
    "domainId": "concurrency-consistency",
    "badge": "竞态条件",
    "oneLiner": "结果依赖未约束的并发执行顺序。",
    "plainExplanation": "多个请求各自读取旧状态再更新，即使没有内存数据竞争也可能破坏业务规则。数据库条件更新和唯一约束可保护跨进程不变量。",
    "mechanicLink": "多名执行者依旧值各自出手会改乱共享状态，条件校验或锁让行动顺序明确。",
    "goPracticeTip": "Go 用 race 检测内存访问问题，业务并发另用重复请求和条件更新验证。",
    "codeSnippet": "func reserve(ctx context.Context, id int64) error {\n    result, err := db.ExecContext(ctx,\n        \"UPDATE stock SET n=n-1 WHERE id=? AND n>0\", id)\n    if err != nil {\n        return err\n    }\n    return requireOneRow(result)\n}",
    "painPoint": "两个请求都读到剩余一份资源，各自成功扣减导致负数。",
    "workingPrinciple": [
      "识别跨读改写的不变量",
      "内存访问使用同一锁保护",
      "跨进程写入使用条件更新或唯一约束"
    ],
    "tradeoffsAndPitfalls": [
      "race检测主要覆盖内存竞争",
      "业务竞争需要并发请求验证"
    ],
    "relatedIds": [
      "optimistic-lock",
      "mutex"
    ]
  },
  {
    "id": "critical-section",
    "domainId": "concurrency-consistency",
    "badge": "临界区",
    "oneLiner": "访问共享可变状态的受保护代码区域。",
    "plainExplanation": "锁需要覆盖完整不变量，读取与修改之间提前解锁会留下竞争窗口。持锁时间过长则放大排队。",
    "mechanicLink": "共享状态收进受保护的狭窄通道，只让满足访问规则的执行者改动。",
    "goPracticeTip": "Go 在临界区只完成必要内存操作，网络请求放到锁外并复核版本。",
    "codeSnippet": "func incrementIf(expected, next int64) bool {\n    mu.Lock()\n    defer mu.Unlock()\n    if state.Value != expected {\n        return false\n    }\n    state.Value = next\n    return true\n}",
    "painPoint": "读完状态就释放锁，修改时其他请求已改变前置条件。",
    "workingPrinciple": [
      "明确共享不变量",
      "用同一临界区覆盖检查和修改",
      "将网络等待移到锁外并复核版本"
    ],
    "tradeoffsAndPitfalls": [
      "临界区过长会放大等待",
      "提前解锁需要重新校验条件"
    ],
    "relatedIds": [
      "mutex",
      "optimistic-lock"
    ]
  },
  {
    "id": "mutex",
    "domainId": "concurrency-consistency",
    "badge": "互斥锁 Mutex",
    "oneLiner": "用同一把锁保护共享状态，持锁完成最小读写。",
    "plainExplanation": "sync.Mutex 保护共享内存，所有访问路径都需遵循相同规则。普通 Mutex 不支持重入，复制已使用的锁会破坏约束。",
    "mechanicLink": "互斥堡垒把共享状态锁在临界区内，来袭者只能逐一过关。",
    "goPracticeTip": "Go 通过指针传递含锁对象，避免持锁等待网络与用户回调。",
    "codeSnippet": "type Counter struct {\n    mu sync.Mutex\n    value int64\n}\nfunc (c *Counter) Add(delta int64) int64 {\n    c.mu.Lock()\n    defer c.mu.Unlock()\n    c.value += delta\n    return c.value\n}",
    "painPoint": "多个协程同时修改映射，计数丢失甚至触发程序错误。",
    "workingPrinciple": [
      "用同一把锁保护共享状态",
      "持锁完成最小读写",
      "通过defer确保所有路径释放"
    ],
    "tradeoffsAndPitfalls": [
      "已使用的锁按指针传递",
      "持锁调用未知回调可能重入死锁"
    ],
    "relatedIds": [
      "critical-section",
      "deadlock"
    ]
  },
  {
    "id": "rwmutex",
    "domainId": "concurrency-consistency",
    "badge": "读写锁 RWMutex",
    "oneLiner": "读取时加读锁保持只读，修改时加写锁排除其他访问。",
    "plainExplanation": "读锁之间可以并行，写锁与读写锁互斥。读多并不保证读写锁更快，锁开销与写等待需实际测量。",
    "mechanicLink": "读写双闸挡住冲突访问，倒下时释放等待者，让系统重新流转。",
    "goPracticeTip": "Go 读锁期间只读共享状态，避免读锁直接升级成写锁。",
    "codeSnippet": "type Snapshot struct {\n    mu sync.RWMutex\n    value Config\n}\nfunc (s *Snapshot) Read() Config {\n    s.mu.RLock()\n    defer s.mu.RUnlock()\n    return s.value // Config的引用字段发布后保持只读。\n}",
    "painPoint": "读多场景使用互斥锁串行读取，盲换读写锁后写延迟又升高。",
    "workingPrinciple": [
      "读取时加读锁保持只读",
      "修改时加写锁排除其他访问",
      "测量锁等待再决定采用方案"
    ],
    "tradeoffsAndPitfalls": [
      "读锁内修改仍会产生竞争",
      "读锁升级写锁需要先释放再复核"
    ],
    "relatedIds": [
      "mutex",
      "race-condition"
    ]
  },
  {
    "id": "pessimistic-lock",
    "domainId": "concurrency-consistency",
    "badge": "悲观锁",
    "oneLiner": "先获得互斥访问，再完成冲突操作。",
    "plainExplanation": "数据库行锁常用于串行处理同一记录的写入，锁范围与执行计划有关。长事务和不一致加锁顺序会增加等待与死锁。",
    "mechanicLink": "典狱官先锁住目标数据行，冲突写入只能原地等待。",
    "goPracticeTip": "Go 在事务内执行 SELECT FOR UPDATE，立即处理结果并尽快提交。",
    "codeSnippet": "func lockedUpdate(ctx context.Context, tx *sql.Tx, id int64) error {\n    row := tx.QueryRowContext(ctx,\n        \"SELECT stock FROM items WHERE id=? FOR UPDATE\", id)\n    if err := row.Scan(&stock); err != nil {\n        return err\n    }\n    return updateStock(ctx, tx, stock)\n}",
    "painPoint": "两个事务同时按旧数据更新，单行资源约束被破坏。",
    "workingPrinciple": [
      "事务中定位记录并加行锁",
      "持锁检查约束并完成更新",
      "尽快提交释放锁"
    ],
    "tradeoffsAndPitfalls": [
      "索引决定扫描和锁范围",
      "持锁等待外部调用会拖长事务"
    ],
    "relatedIds": [
      "deadlock",
      "acid"
    ]
  },
  {
    "id": "optimistic-lock",
    "domainId": "concurrency-consistency",
    "badge": "乐观锁 CAS",
    "oneLiner": "读取值和版本，更新时附带原版本条件。",
    "plainExplanation": "先读取版本，再带版本条件更新，受影响行数为零意味着发生冲突。重试必须重新读取和计算，不能无限重放旧写入。",
    "mechanicLink": "版本印记吻合才挥出校验斩，条件更新为这次出击护航。",
    "goPracticeTip": "Go 检查 RowsAffected，把冲突表达成可识别业务结果。",
    "codeSnippet": "func update(ctx context.Context, id, version int64, value string) error {\n    result, err := db.ExecContext(ctx,\n        \"UPDATE items SET value=?, version=version+1 WHERE id=? AND version=?\", value, id, version)\n    if err != nil {\n        return err\n    }\n    return requireOneRow(result)\n}",
    "painPoint": "并发请求后提交者覆盖了先提交的新状态。",
    "workingPrinciple": [
      "读取值和版本",
      "更新时附带原版本条件",
      "检查受影响行数并把冲突反馈给调用者"
    ],
    "tradeoffsAndPitfalls": [
      "冲突后重新读取与计算",
      "热点高冲突场景需要限制重试"
    ],
    "relatedIds": [
      "race-condition",
      "mvcc"
    ]
  },
  {
    "id": "distributed-lock",
    "domainId": "concurrency-consistency",
    "badge": "分布式锁",
    "oneLiner": "协调多个进程对共享资源的访问。",
    "plainExplanation": "租约到期后旧持有者可能仍在执行，单纯续租无法消除这种情况。关键写入需用隔离令牌或存储端条件验证拒绝过期持有者。",
    "mechanicLink": "租约铁印为守门节点刻下持有期限，稳固的防线来自有序接管。",
    "goPracticeTip": "Go 解锁校验持有者身份，写入时验证单调递增令牌。",
    "codeSnippet": "func fenced(ctx context.Context, key string) error {\n    lease, err := locker.Acquire(ctx, key)\n    if err != nil { return err }\n    defer func() {\n        releaseCtx, cancel := context.WithTimeout(serviceCtx, time.Second)\n        defer cancel()\n        if err := lease.ReleaseOwned(releaseCtx); err != nil { report(err) }\n    }()\n    return storage.WriteFenced(ctx, key, lease.Fence(), value)\n}",
    "painPoint": "租约过期后旧任务仍执行，与新持有者同时写入。",
    "workingPrinciple": [
      "获取带唯一持有者和期限的租约",
      "关键写入携带单调隔离令牌",
      "释放时核对持有者并处理结果"
    ],
    "tradeoffsAndPitfalls": [
      "续租无法消除暂停后的旧写入",
      "存储端必须实际拒绝旧令牌"
    ],
    "relatedIds": [
      "split-brain",
      "optimistic-lock"
    ]
  },
  {
    "id": "deadlock",
    "domainId": "concurrency-consistency",
    "badge": "死锁",
    "oneLiner": "任务相互等待对方释放资源而无法推进。",
    "plainExplanation": "形成等待环且没有抢占机制时，任务可能永久阻塞。数据库可能检测并中止一方，应用仍需正确回滚和有界重试。",
    "mechanicLink": "双方各持一把钥匙等待对方开门，固定拿锁顺序才能打通这段僵局。",
    "goPracticeTip": "Go 统一锁顺序，避免持锁调用未知回调，并查看阻塞堆栈。",
    "codeSnippet": "func move(first, second *sync.Mutex) {\n    // 调用方按稳定资源ID排序，first始终先于second。\n    first.Lock()\n    defer first.Unlock()\n    second.Lock()\n    defer second.Unlock()\n    source.Value--\n    target.Value++\n}",
    "painPoint": "多个任务相互等待锁，CPU很低但请求持续堆积。",
    "workingPrinciple": [
      "按统一顺序获取多个锁",
      "缩短持锁路径并消除循环调用",
      "发生数据库死锁时回滚并有限重试"
    ],
    "tradeoffsAndPitfalls": [
      "超时只限制等待时间",
      "Go互斥锁自身没有Context取消接口"
    ],
    "relatedIds": [
      "mutex",
      "pessimistic-lock"
    ]
  },
  {
    "id": "mvcc",
    "domainId": "concurrency-consistency",
    "badge": "MVCC",
    "oneLiner": "通过多个版本为读取提供合适快照。",
    "plainExplanation": "MVCC 让部分读取无需与写入互相阻塞，快照可见性由隔离级别决定。它仍需要锁和冲突处理，长事务也会阻碍旧版本清理。",
    "mechanicLink": "旧快照护住读者，新版本分身继续前行，两道身影各循自己的时间线。",
    "goPracticeTip": "Go 控制事务持续时间，明确快照读与锁定读的区别。",
    "codeSnippet": "func snapshotRead(ctx context.Context) error {\n    tx, err := db.BeginTx(ctx, &sql.TxOptions{Isolation: sql.LevelRepeatableRead})\n    if err != nil {\n        return err\n    }\n    defer tx.Rollback()\n    return readSnapshot(ctx, tx)\n}",
    "painPoint": "读写互相阻塞，或长事务让历史版本长期无法清理。",
    "workingPrinciple": [
      "写入生成带事务信息的新版本",
      "快照根据隔离级别选择可见版本",
      "清理无活跃读者依赖的旧版本"
    ],
    "tradeoffsAndPitfalls": [
      "快照读与锁定读语义不同",
      "长期事务增加版本保留成本"
    ],
    "relatedIds": [
      "acid",
      "optimistic-lock"
    ]
  },
  {
    "id": "acid",
    "domainId": "concurrency-consistency",
    "badge": "事务 ACID",
    "oneLiner": "原子性、一致性、隔离性和持久性约束事务。",
    "plainExplanation": "数据库保证事务按其契约提交或回滚，业务约束仍需由正确的操作和约束表达。隔离级别不同可能允许不同并发现象。",
    "mechanicLink": "事务把一组状态变更收为一次完整行动，提交边界守住共同的不变量。",
    "goPracticeTip": "Go 所有事务内语句使用 tx，提交错误需按驱动契约判断结果是否已知。",
    "codeSnippet": "func writeAtomic(ctx context.Context) error {\n    tx, err := db.BeginTx(ctx, nil)\n    if err != nil {\n        return err\n    }\n    defer tx.Rollback()\n    if err := writeRows(ctx, tx); err != nil {\n        return err\n    }\n    return tx.Commit()\n}",
    "painPoint": "多步写入一半成功，进程中断后缺少一致恢复结果。",
    "workingPrinciple": [
      "事务内执行需要原子完成的语句",
      "用约束和隔离保护并发规则",
      "提交持久化或回滚全部变更"
    ],
    "tradeoffsAndPitfalls": [
      "事务内语句统一通过tx执行",
      "提交错误可能需要查明最终结果"
    ],
    "relatedIds": [
      "relational-db",
      "idempotency"
    ]
  },
  {
    "id": "strong-consistency",
    "domainId": "concurrency-consistency",
    "badge": "强一致性",
    "oneLiner": "需要明确每次读写所承诺的可见顺序。",
    "plainExplanation": "线性一致性要求操作像按实时顺序在单点执行，是常见的强一致性契约。它与事务隔离级别的可串行化是不同维度。",
    "mechanicLink": "所有读取遵循同一条可见顺序，队伍据此确认刚完成的状态变化。",
    "goPracticeTip": "Go 关键余额读取选择存储明确支持的读模式，避免默认走异步副本。",
    "codeSnippet": "func fresh(ctx context.Context, key string) (any, error) {\n    // 选择存储明确承诺的线性读取。\n    // 线性一致性和可串行化属于不同维度。\n    result, err := store.LinearizableRead(ctx, key)\n    if err != nil {\n        return nil, err\n    }\n    return result, nil\n}",
    "painPoint": "新写入已成功，关键读取却获得旧值并作出错误决定。",
    "workingPrinciple": [
      "选择存储明确承诺的线性读取",
      "读写通过可确认的主权顺序执行",
      "分区时按契约拒绝无法满足的请求"
    ],
    "tradeoffsAndPitfalls": [
      "线性一致性和可串行化属于不同维度",
      "跨地域协调增加延迟"
    ],
    "relatedIds": [
      "cap",
      "split-brain"
    ]
  },
  {
    "id": "eventual-consistency",
    "domainId": "concurrency-consistency",
    "badge": "最终一致性",
    "oneLiner": "可靠记录变更并持续重试，用版本比较处理乱序和重复。",
    "plainExplanation": "短时间内不同读取可能看到不同值，收敛依赖可靠同步与冲突处理。业务需明确可接受的延迟和长期不一致的修复方式。",
    "mechanicLink": "每次故障留下的差异进入补偿流程，天平逐点追平可用性。",
    "goPracticeTip": "Go 异步处理采用版本比较和周期对账，监控最老未同步事件。",
    "codeSnippet": "func repairVersion(ctx context.Context, remote, source Row) error {\n    // 可靠记录变更并持续重试。\n    // 收敛依赖同步链路恢复。\n    if remote.Version < source.Version {\n        return repair(ctx, source)\n    }\n    return nil\n}",
    "painPoint": "异步副本偶尔落后且长时间没有追平，页面持续显示旧状态。",
    "workingPrinciple": [
      "可靠记录变更并持续重试",
      "用版本比较处理乱序和重复",
      "对账检测缺失并重建投影"
    ],
    "tradeoffsAndPitfalls": [
      "收敛依赖同步链路恢复",
      "关键决策需要明确新鲜度保证"
    ],
    "relatedIds": [
      "data-heterogeneity",
      "cross-system-reconciliation"
    ]
  },
  {
    "id": "idempotency",
    "domainId": "concurrency-consistency",
    "badge": "幂等",
    "oneLiner": "同一业务请求重复执行产生同一有效结果。",
    "plainExplanation": "网络超时不能证明服务端未写入，请求标识应覆盖完整业务操作。去重记录和业务写入需原子绑定，并对相同标识的不同参数报冲突。",
    "mechanicLink": "同一业务键唤回已记录的结果，情报再次可取，系统免受重复损耗。",
    "goPracticeTip": "Go 使用唯一业务键与事务保存结果，重复请求读取原结果。",
    "codeSnippet": "func applyOnce(ctx context.Context, requestID string, command Command) error {\n    tx, err := begin(ctx)\n    if err != nil {\n        return err\n    }\n    defer tx.Rollback()\n    return applyOnceAndCommit(ctx, tx, requestID, command)\n}",
    "painPoint": "写入成功后响应丢失，重试又执行一次副作用。",
    "workingPrinciple": [
      "为完整操作分配稳定请求键",
      "事务中绑定请求摘要、写入与结果",
      "重复请求返回原结果或参数冲突"
    ],
    "tradeoffsAndPitfalls": [
      "去重记录要覆盖重试生命周期",
      "先查后写缺少唯一约束仍有竞争"
    ],
    "relatedIds": [
      "retry-backoff",
      "read-path-side-effects"
    ]
  },
  {
    "id": "retry-backoff",
    "domainId": "concurrency-consistency",
    "badge": "重试与退避",
    "oneLiner": "只重试可恢复故障，并限制次数和总时间。",
    "plainExplanation": "固定间隔会使大量客户端同步重试，指数退避加抖动可分散压力。写入重试需先保证幂等，多层重试会相乘。",
    "mechanicLink": "失败后的再次出击先退避片刻并加入抖动，有限预算避免重试叠成新的洪峰。",
    "goPracticeTip": "Go 将等待纳入 Context，总预算耗尽立即停止。",
    "codeSnippet": "func waitRetry(ctx context.Context, attempt int) error {\n    exponent := min(attempt, 6)\n    base := 10 * time.Millisecond * time.Duration(1<<exponent)\n    delay := base/2 + time.Duration(rand.Int64N(int64(base/2)+1))\n    timer := time.NewTimer(delay)\n    defer timer.Stop()\n    select {\n    case <-timer.C: return nil\n    case <-ctx.Done(): return ctx.Err()\n    }\n}",
    "painPoint": "依赖刚恢复就被同步重试压垮，多层重试次数成倍增长。",
    "workingPrinciple": [
      "只对可恢复错误重试",
      "指数退避加入有界随机抖动",
      "总次数和总截止时间同时受限"
    ],
    "tradeoffsAndPitfalls": [
      "写入重试先建立幂等契约",
      "退避等待也响应上游取消"
    ],
    "relatedIds": [
      "idempotency",
      "context"
    ]
  },
  {
    "id": "compensation",
    "domainId": "concurrency-consistency",
    "badge": "补偿",
    "oneLiner": "用新的业务操作修复已完成步骤的影响。",
    "plainExplanation": "跨服务流程失败时，已提交操作通常无法由本地事务回滚。补偿也可能失败，需要幂等、重试、审计与人工处置入口。",
    "mechanicLink": "已完成的步骤留下影响，补偿沿原业务凭据追加反向操作，让战线重新协调。",
    "goPracticeTip": "Go 为正向步骤和补偿记录状态，重复补偿返回已有结果。",
    "codeSnippet": "func compensate(ctx context.Context, operationID string) error {\n    // 持久化正向步骤与结果。\n    // 补偿会产生新事实。\n    if err := cancelReservation(ctx, operationID); err != nil {\n        return scheduleCompensation(ctx, operationID, err)\n    }\n    return markCompensated(ctx, operationID)\n}",
    "painPoint": "跨服务前几步已提交，后续失败时本地回滚无法撤销。",
    "workingPrinciple": [
      "持久化正向步骤与结果",
      "按语义生成可重复补偿",
      "失败退避重试并暴露人工处置入口"
    ],
    "tradeoffsAndPitfalls": [
      "补偿会产生新事实",
      "补偿本身也可能失败并需要审计"
    ],
    "relatedIds": [
      "saga",
      "cross-system-reconciliation"
    ]
  },
  {
    "id": "two-phase-commit",
    "domainId": "concurrency-consistency",
    "badge": "2PC 两阶段提交",
    "oneLiner": "协调者先准备，再统一决定提交或回滚。",
    "plainExplanation": "参与者准备后通常需保留资源并等待最终决定，协调者异常可能造成阻塞。恢复日志与事务协议决定后续如何完成。",
    "mechanicLink": "协调者先收齐各方准备结果，再统一发出提交或回滚指令。",
    "goPracticeTip": "Go 使用数据库或事务协调器提供的协议能力，避免手写无恢复日志的跨库提交。",
    "codeSnippet": "func finish(ctx context.Context, txID string) error {\n    // 协调者要求参与者预提交并持久化准备态。\n    // 准备态可能占用资源并阻塞。\n    decision, err := coordinator.Status(ctx, txID)\n    if err != nil {\n        return err\n    }\n    return participant.Finish(ctx, txID, decision)\n}",
    "painPoint": "两个数据库分别提交，协调者故障后双方结果不一致。",
    "workingPrinciple": [
      "协调者要求参与者预提交并持久化准备态",
      "记录全局提交或中止决定",
      "参与者恢复后查询决定完成事务"
    ],
    "tradeoffsAndPitfalls": [
      "准备态可能占用资源并阻塞",
      "恢复日志需要可靠存储和协议支持"
    ],
    "relatedIds": [
      "acid",
      "tcc-transaction"
    ]
  },
  {
    "id": "tcc-transaction",
    "domainId": "concurrency-consistency",
    "badge": "TCC 分布式事务",
    "oneLiner": "先预留再确认或取消，协调跨服务资源状态。",
    "plainExplanation": "业务显式实现 Try-Confirm-Cancel，准备阶段先保留可用资源。确认和取消需要幂等，并处理空取消、悬挂与重复消息。此处是业务资源预留协议，与数据库三阶段提交协议有不同的阶段和职责。",
    "mechanicLink": "预留锁定目标、确认推进战线、取消释放余量，三段协作稳住全局。",
    "goPracticeTip": "Go 用事务状态机校验阶段，Cancel 先到时也记录取消状态以阻止后来的 Try。",
    "codeSnippet": "func confirm(ctx context.Context, state State, operationID string) error {\n    switch state {\n    case Tried:\n        return confirmOnce(ctx, operationID)\n    case Confirmed:\n        return nil\n    default: return ErrInvalidTransition\n    }\n}",
    "painPoint": "跨服务资源一边成功一边失败，释放与确认消息又反复重试。",
    "workingPrinciple": [
      "Try按操作键预留资源",
      "Confirm幂等确认已预留状态",
      "Cancel幂等释放并记录提前取消"
    ],
    "tradeoffsAndPitfalls": [
      "空取消记录阻止后来的悬挂Try",
      "每阶段需要状态条件与超时恢复"
    ],
    "relatedIds": [
      "two-phase-freeze-settle",
      "saga"
    ]
  },
  {
    "id": "saga",
    "domainId": "concurrency-consistency",
    "badge": "Saga 补偿事务",
    "oneLiner": "多个本地事务串联，失败时执行对应补偿。",
    "plainExplanation": "每一步可以提交本地事务，后续失败通过反向业务操作恢复可接受状态。中间状态可能对外可见，补偿语义需按业务定义。",
    "mechanicLink": "挽歌使退出时沿已完成的步骤施放补偿，让幸存队友重整战力。",
    "goPracticeTip": "Go 持久化每步状态，重启后从记录恢复，补偿按逆序且可重复。",
    "codeSnippet": "func undo(ctx context.Context, completed int, sagaID string) error {\n    for i := completed - 1; i >= 0; i-- {\n        if err := steps[i].Compensate(ctx, sagaID); err != nil {\n        return err\n    }\n    }\n    return nil\n}",
    "painPoint": "长流程中间步骤已提交，末步失败后状态无法直接回滚。",
    "workingPrinciple": [
      "按步骤持久化本地结果",
      "后续失败沿完成顺序逆向补偿",
      "恢复任务从日志继续且每步幂等"
    ],
    "tradeoffsAndPitfalls": [
      "中间状态可能被其他请求看到",
      "补偿顺序与业务语义一起设计"
    ],
    "relatedIds": [
      "compensation",
      "idempotency"
    ]
  },
  {
    "id": "cap",
    "domainId": "concurrency-consistency",
    "badge": "CAP",
    "oneLiner": "网络分区时一致性与可用性存在取舍。",
    "plainExplanation": "CAP 中一致性通常指线性一致性，可用性指非故障节点请求得到响应。分区发生时无法同时保证两者，平时的延迟与一致性仍需单独权衡。",
    "mechanicLink": "链路分区隔开两支队伍时，读取与写入按一致性和可用目标选择推进方式。",
    "goPracticeTip": "Go 通过故障注入测试分区时的读写结果，明确返回拒绝还是较旧数据。",
    "codeSnippet": "func read(ctx context.Context, policy Policy) (Value, error) {\n    if policy == Linearizable {\n        if !quorum.Available() { return Value{}, ErrUnavailable }\n        return store.ReadLinearizable(ctx, key)\n    }\n    value, err := replica.Read(ctx, key)\n    if err != nil { return Value{}, err }\n    return value, nil\n}",
    "painPoint": "网络分区时各节点继续写入，恢复后出现互相冲突的事实。",
    "workingPrinciple": [
      "定义分区时的读写契约",
      "要求线性一致时仅允许可仲裁一侧写入",
      "允许旧读时标记一致性级别与收敛方式"
    ],
    "tradeoffsAndPitfalls": [
      "分区下的一致性与可用性需要取舍",
      "正常时期的延迟权衡另行评估"
    ],
    "relatedIds": [
      "strong-consistency",
      "eventual-consistency"
    ]
  },
  {
    "id": "split-brain",
    "domainId": "concurrency-consistency",
    "badge": "脑裂",
    "oneLiner": "多个节点同时认为自己有写入主权。",
    "plainExplanation": "网络隔离或租约处理错误可能产生双主写入，引发冲突和数据分叉。仲裁、隔离旧主与存储端令牌验证可限制风险。",
    "mechanicLink": "两座阵地同时宣告写入主权会产生冲突，隔离令牌让旧持有者退出指挥。",
    "goPracticeTip": "Go 写请求携带主权纪元，存储拒绝旧纪元写入，恢复后做数据核对。",
    "codeSnippet": "func writeAtEpoch(ctx context.Context, cmd Command) error {\n    leadership, err := quorum.Current(ctx)\n    if err != nil {\n        return err\n    }\n    if leadership.Owner != instanceID { return ErrNotLeader }\n    // 存储在原子写入条件中校验纪元，拒绝旧主。\n    return storage.WriteAtEpoch(ctx, leadership.Epoch, cmd)\n}",
    "painPoint": "网络隔离后两个节点都宣称主权，同时接受冲突写入。",
    "workingPrinciple": [
      "通过多数派仲裁确定当前纪元",
      "写请求携带隔离令牌",
      "存储拒绝旧主写入并核对分叉数据"
    ],
    "tradeoffsAndPitfalls": [
      "仅客户端刷新主地址仍有旧写风险",
      "恢复冲突需要审计和明确规则"
    ],
    "relatedIds": [
      "distributed-lock",
      "failover"
    ]
  },
  {
    "id": "tcp",
    "domainId": "gateway-boundary",
    "badge": "TCP",
    "oneLiner": "可靠有序的数据流需要应用层定义消息边界。",
    "plainExplanation": "TCP 提供连接、重传与顺序交付，但一次 Read 不保证返回完整业务消息。连接中断时还可能无法确定对端是否处理了请求。",
    "mechanicLink": "序号、确认与重传串成有序补给线，应用再按消息边界拆出每份情报。",
    "goPracticeTip": "Go 使用长度前缀或成熟协议解码，设置读写截止时间。",
    "codeSnippet": "func header(conn net.Conn, timeout time.Duration) error {\n    if err := conn.SetReadDeadline(time.Now().Add(timeout)); err != nil {\n        return err\n    }\n    header := make([]byte, 4)\n    _, err := io.ReadFull(conn, header)\n    return err\n    return err\n}",
    "painPoint": "一次Read只读到半个请求，解码器把后续数据当作新消息。",
    "workingPrinciple": [
      "以长度前缀或分隔协议确定边界",
      "循环读满并限制报文体积",
      "配置截止时间处理断连和半包"
    ],
    "tradeoffsAndPitfalls": [
      "数据流保持顺序但缺少消息边界",
      "连接断开后写入结果可能未知"
    ],
    "relatedIds": [
      "http",
      "rpc"
    ]
  },
  {
    "id": "udp",
    "domainId": "gateway-boundary",
    "badge": "UDP",
    "oneLiner": "面向数据报，应用自行处理丢失和乱序。",
    "plainExplanation": "UDP 保留报文边界，但不保证到达、顺序或去重。大报文分片、拥塞与路径 MTU 都影响可靠性。",
    "mechanicLink": "无连接信使疾冲前线，散落的报文残片留下下一步行动的线索。",
    "goPracticeTip": "Go 检查报文长度与来源，业务按需增加序列号和超时逻辑。",
    "codeSnippet": "func receive(conn *net.UDPConn) error {\n    buf := make([]byte, maxDatagram+1)\n    n, addr, err := conn.ReadFrom(buf)\n    if err != nil { return err }\n    if n > maxDatagram { return ErrTooLarge }\n    if !allowedSource(addr) { return ErrForbidden }\n    if n < minimumHeader { return ErrInvalidPacket }\n    return handlePacket(buf[:n], addr)\n}",
    "painPoint": "报文丢失或乱序后状态更新重复，接收端误信伪造来源。",
    "workingPrinciple": [
      "校验来源与报文长度",
      "协议层按需携带序号与确认",
      "用超时和去重处理丢失重传"
    ],
    "tradeoffsAndPitfalls": [
      "报文可能重复且顺序变化",
      "可靠语义会增加应用协议成本"
    ],
    "relatedIds": [
      "tcp",
      "idempotency"
    ]
  },
  {
    "id": "http",
    "domainId": "gateway-boundary",
    "badge": "HTTP",
    "oneLiner": "请求响应协议定义方法、状态和消息语义。",
    "plainExplanation": "HTTP 运行在传输层之上，连接复用与不同版本影响资源使用。状态码说明协议结果，业务错误还需稳定的响应契约。",
    "mechanicLink": "请求方法与响应状态组成通行文书，网关据此识别入口动作与处理结果。",
    "goPracticeTip": "Go 复用 http.Client，关闭响应体并限制读取体积。",
    "codeSnippet": "func fetch(ctx context.Context, req *http.Request) ([]byte, error) {\n    resp, err := client.Do(req)\n    if err != nil {\n        return err\n    }\n    defer resp.Body.Close()\n    return decodeLimited(resp.Body)\n}",
    "painPoint": "响应体未关闭导致连接复用失效，大响应又耗尽内存。",
    "workingPrinciple": [
      "复用有超时的客户端",
      "检查状态码并有界读取响应",
      "关闭响应体并按契约处理重试"
    ],
    "tradeoffsAndPitfalls": [
      "连接超时与请求总预算分别配置",
      "重定向需遵守目标访问约束"
    ],
    "relatedIds": [
      "rpc",
      "dirty-request"
    ]
  },
  {
    "id": "forward-proxy",
    "domainId": "gateway-boundary",
    "badge": "正向代理",
    "oneLiner": "校验允许协议和目标主机，解析并限制目标地址范围。",
    "plainExplanation": "客户端把请求交给代理，由代理向目标服务建立连接。常用于出口控制和访问策略，目标地址校验还需防止服务端请求伪造。",
    "mechanicLink": "代理替出征的客户端探路，将请求送向外部目标并带回应答。",
    "goPracticeTip": "Go 配置受控出口，校验协议、主机及解析后的地址范围。",
    "codeSnippet": "func proxy(ctx context.Context, rawURL string) error {\n    target, err := validateTargetAndAddresses(ctx, rawURL)\n    if err != nil {\n        return err\n    }\n    callCtx, cancel := context.WithTimeout(ctx, proxyBudget)\n    defer cancel()\n    return fetchThroughProxy(callCtx, target)\n}",
    "painPoint": "任意目标代理形成越权出口，内部地址被外部请求访问。",
    "workingPrinciple": [
      "校验允许协议和目标主机",
      "解析并限制目标地址范围",
      "转发时保留必要身份并记录审计"
    ],
    "tradeoffsAndPitfalls": [
      "DNS变化可能改变实际目标",
      "重定向与直连都需要同一出口策略"
    ],
    "relatedIds": [
      "reverse-proxy",
      "dirty-request"
    ]
  },
  {
    "id": "reverse-proxy",
    "domainId": "gateway-boundary",
    "badge": "反向代理",
    "oneLiner": "代表服务端接收请求并转发给后端。",
    "plainExplanation": "客户端访问统一入口，代理选择后端并可终止 TLS 或处理路由。代理转发头和真实来源需要在可信边界内解析。",
    "mechanicLink": "代理守在服务入口接住来流，再把请求交给合适的后排节点。",
    "goPracticeTip": "Go 只信任受控代理写入的来源头，避免客户端伪造身份信息。",
    "codeSnippet": "func forward(ctx context.Context, req *http.Request) error {\n    upstream, err := url.Parse(configuredUpstream)\n    if err != nil {\n        return err\n    }\n    proxy := httputil.NewSingleHostReverseProxy(upstream)\n    proxy.ServeHTTP(w, r)\n}",
    "painPoint": "来源头被客户端伪造，服务误信代理传递的身份。",
    "workingPrinciple": [
      "代理终止外部连接并选取后端",
      "清理外部伪造头后写入可信上下文",
      "后端仅信任受控代理链"
    ],
    "tradeoffsAndPitfalls": [
      "转发增加独立故障点",
      "超时和请求体限制要覆盖两端"
    ],
    "relatedIds": [
      "api-gateway",
      "l7-lb"
    ]
  },
  {
    "id": "l4-lb",
    "domainId": "gateway-boundary",
    "badge": "四层负载均衡",
    "oneLiner": "按连接四元组选择后端，连接生命周期内固定转发。",
    "plainExplanation": "LVS 等方案通常依据地址、端口和连接状态分发，通常不解释 HTTP 路径。长连接可能固定到一个后端，影响负载均匀性。",
    "mechanicLink": "四层铁闸在入口承接连接并分散负载，让后排持续释放火力。",
    "goPracticeTip": "Go 客户端结合连接复用观察实例分布，避免通过增加无界连接缓解偏斜。",
    "codeSnippet": "func connect(ctx context.Context) (net.Conn, error) {\n    endpoint, err := picker.PickConnection(ctx)\n    if err != nil {\n        return nil, err\n    }\n    dialer := net.Dialer{Timeout: 200*time.Millisecond}\n    conn, err := dialer.DialContext(ctx, \"tcp\", endpoint)\n    if err != nil { return nil, err }\n    return conn, nil\n}",
    "painPoint": "长连接集中在少数实例，新增实例后请求仍然偏斜。",
    "workingPrinciple": [
      "按连接四元组选择后端",
      "连接生命周期内固定转发",
      "结合活动连接与健康状态调整新连接"
    ],
    "tradeoffsAndPitfalls": [
      "四层转发看不到应用方法",
      "复用长连接会延缓负载重新分布"
    ],
    "relatedIds": [
      "load-balancing",
      "l7-lb"
    ]
  },
  {
    "id": "l7-lb",
    "domainId": "gateway-boundary",
    "badge": "七层负载均衡",
    "oneLiner": "理解应用协议后按路径、头等内容路由。",
    "plainExplanation": "Nginx 与 Envoy 可按 HTTP 信息分配请求，也会引入协议解析和缓冲开销。多层超时与重试需要保持同一总预算。",
    "mechanicLink": "裁决门看清应用协议与路径，将来袭请求逐一分流处置。",
    "goPracticeTip": "Go 服务处理器设定读取、写入和请求体限制，记录代理传递的截止信息。",
    "codeSnippet": "func serve(handler http.Handler) error {\n    server := &http.Server{\n        Addr: \":8080\", Handler: handler,\n        ReadHeaderTimeout: 2 * time.Second,\n        ReadTimeout: 5 * time.Second,\n        WriteTimeout: 5 * time.Second,\n        MaxHeaderBytes: 16 * 1024,\n    }\n    return server.ListenAndServe()\n}",
    "painPoint": "所有接口走同一路由，昂贵请求压垮同一后端。",
    "workingPrinciple": [
      "解析应用层协议与路径",
      "按方法、权重和健康规则路由",
      "限制请求体与后端等待预算"
    ],
    "tradeoffsAndPitfalls": [
      "协议解析增加CPU开销",
      "重试写请求需要幂等支持"
    ],
    "relatedIds": [
      "l4-lb",
      "reverse-proxy"
    ]
  },
  {
    "id": "waf",
    "domainId": "gateway-boundary",
    "badge": "WAF",
    "oneLiner": "在 Web 入口识别和拦截部分攻击模式。",
    "plainExplanation": "WAF 根据规则或行为检测过滤恶意请求，误拦与漏拦都可能存在。业务鉴权、参数校验和防注入仍应在应用内部落实。",
    "mechanicLink": "入口规则截住恶意请求，拦截记录顺势揭开下一条威胁线索。",
    "goPracticeTip": "Go 保持参数化 SQL 与权限校验，拦截日志过滤凭据。",
    "codeSnippet": "func checked(ctx context.Context, input Input) error {\n    if err := authorize(ctx, user, resource); err != nil {\n        return err\n    }\n    if err := validate(req); err != nil {\n        return err\n    }\n    return execute(ctx, req)\n}",
    "painPoint": "恶意输入批量探测接口，直接进入昂贵解析与查询路径。",
    "workingPrinciple": [
      "入口按协议和规则检查请求",
      "拦截显著异常并限速",
      "保留脱敏证据持续调整规则"
    ],
    "tradeoffsAndPitfalls": [
      "规则可能误伤合法输入",
      "参数化查询与授权仍在服务侧落实"
    ],
    "relatedIds": [
      "dirty-request",
      "api-gateway"
    ]
  },
  {
    "id": "api-gateway",
    "domainId": "gateway-boundary",
    "badge": "集中式与分布式 API 网关",
    "oneLiner": "集中入口统一策略，分布式执行把策略靠近服务。",
    "plainExplanation": "集中网关便于统一认证和路由，也要规划自身容量与冗余。分布式代理分散转发负载，却增加配置传播与策略一致性要求。",
    "mechanicLink": "网关在入口校验身份、限流与路由，靠近服务的治理层继续执行统一策略。",
    "goPracticeTip": "Go 在服务侧继续校验授权，明确网关身份传播和信任范围。",
    "codeSnippet": "func authorize(ctx context.Context, req Request) error {\n    // 集中接收并校验外部身份。\n    // 后端继续校验资源权限。\n    claims, err := verifyGatewayIdentity(r)\n    if err != nil {\n        return err\n    }\n    return authorize(ctx, claims, action)\n}",
    "painPoint": "各服务重复实现认证路由，策略差异造成越权和保护缺口。",
    "workingPrinciple": [
      "集中接收并校验外部身份",
      "按接口策略执行限流与路由",
      "向后端传播可信调用上下文"
    ],
    "tradeoffsAndPitfalls": [
      "后端继续校验资源权限",
      "集中部署需要冗余和独立容量预算"
    ],
    "relatedIds": [
      "reverse-proxy",
      "rate-limit"
    ]
  },
  {
    "id": "cdn",
    "domainId": "gateway-boundary",
    "badge": "CDN",
    "oneLiner": "边缘节点缓存和交付可缓存内容。",
    "plainExplanation": "CDN 缩短用户到内容的路径，命中率受缓存键和失效策略影响。带身份内容若错误共享缓存，可能泄露用户数据。",
    "mechanicLink": "边缘卫就近递送内容，护住源站的同时把情报送到手中。",
    "goPracticeTip": "Go 为公开与私有响应设置不同 Cache-Control，缓存键包含影响内容的维度。",
    "codeSnippet": "func cacheHeaders(w http.ResponseWriter, public bool) {\n    // 边缘按缓存键存储公开响应。\n    // 缓存键遗漏身份会泄露内容。\n    if privateResponse {\n        w.Header().Set(\"Cache-Control\", \"private, no-store\")\n    } else {\n        w.Header().Set(\"Cache-Control\", \"public, max-age=60\")\n    }\n}",
    "painPoint": "每次静态请求都访问源站，跨地域传输增加延迟与带宽。",
    "workingPrinciple": [
      "边缘按缓存键存储公开响应",
      "按有效期或版本更新内容",
      "回源时限制并发并校验私有数据策略"
    ],
    "tradeoffsAndPitfalls": [
      "缓存键遗漏身份会泄露内容",
      "刷新存在传播延迟且需要版本化资源"
    ],
    "relatedIds": [
      "cache",
      "http"
    ]
  },
  {
    "id": "http-dns",
    "domainId": "gateway-boundary",
    "badge": "HTTP DNS",
    "oneLiner": "通过 HTTP 接口获取解析与调度结果。",
    "plainExplanation": "HTTP DNS 可减少部分本地解析路径问题，但仍需超时、缓存和失败回退。直连 IP 时 TLS 主机校验与原始域名必须保持一致。",
    "mechanicLink": "领航员绕开曲折解析路径，把省下的接入开销交给当前行动。",
    "goPracticeTip": "Go 自定义解析时保留 SNI 和证书校验，解析缓存遵守有效期。",
    "codeSnippet": "func resolve(ctx context.Context, host string) (net.Conn, error) {\n    addresses, err := resolver.LookupHost(ctx, host)\n    if err != nil {\n        return nil, err\n    }\n    // 连接经过地址校验；TLS握手仍以原始host验证证书。\n    conn, err := dialValidatedTLS(ctx, host, addresses)\n    if err != nil { return nil, err }\n    return conn, nil\n}",
    "painPoint": "解析劫持或缓存过期导致请求连接错误服务。",
    "workingPrinciple": [
      "经受控HTTPS接口查询地址",
      "按有效期缓存解析结果",
      "连接时保留原域名SNI和证书校验"
    ],
    "tradeoffsAndPitfalls": [
      "解析成功仍可能连接失败",
      "地址更新需要与连接池生命周期协调"
    ],
    "relatedIds": [
      "tcp",
      "service-discovery"
    ]
  },
  {
    "id": "dirty-request",
    "domainId": "gateway-boundary",
    "badge": "输入边界校验",
    "oneLiner": "外部数据在进入业务前建立可信契约。",
    "plainExplanation": "结构正确并不代表字段范围、权限与状态都合法，解析应限制体积并处理未知字段。内部代码可复用边界已经建立的约束。",
    "mechanicLink": "异常字段混进请求队列，化作挤占战场的小股杂兵。",
    "goPracticeTip": "Go 限制请求体，拒绝未知字段和尾随 JSON，再进行业务字段校验。",
    "codeSnippet": "func decode(w http.ResponseWriter, r *http.Request) (Input, error) {\n    defer r.Body.Close()\n    var input Input\n    dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, 64*1024))\n    dec.DisallowUnknownFields()\n    if err := dec.Decode(&input); err != nil { return Input{}, err }\n    var extra any\n    if err := dec.Decode(&extra); err != io.EOF { return Input{}, ErrTrailingData }\n    if err := validateInput(input); err != nil { return Input{}, err }\n    return input, nil\n}",
    "painPoint": "结构异常和超大输入在服务深处才报错，甚至产生部分写入。",
    "workingPrinciple": [
      "限制请求体积与编码",
      "严格解析字段并拒绝尾随内容",
      "校验范围和权限后进入内部模型"
    ],
    "tradeoffsAndPitfalls": [
      "语法合法仍需语义校验",
      "边界校验通过后内部沿用已建立的契约"
    ],
    "relatedIds": [
      "http",
      "idempotency"
    ]
  },
  {
    "id": "k8s",
    "domainId": "runtime-observability",
    "badge": "K8s 容器编排",
    "oneLiner": "通过声明式期望状态组织工作负载。",
    "plainExplanation": "K8s 调度容器并由控制器持续协调实际状态与期望状态。调度成功不等于业务就绪，还需资源限制和探针配合。",
    "mechanicLink": "编排控制器持续追平期望阵容，补齐副本并将流量交给就绪节点。",
    "goPracticeTip": "Go 服务响应终止信号并完成有界优雅退出，区分就绪与存活。",
    "codeSnippet": "func stop(server *http.Server) error {\n    signalCtx, stop := signal.NotifyContext(context.Background(), syscall.SIGTERM)\n    defer stop()\n    <-signalCtx.Done()\n    ready.Store(false)\n    drainCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)\n    defer cancel()\n    return server.Shutdown(drainCtx)\n}",
    "painPoint": "应用实例崩溃后无人接管，人工重启又缺少统一生命周期。",
    "workingPrinciple": [
      "声明期望副本与资源预算",
      "调度器放置并重建容器",
      "探针与终止流程控制流量接入退出"
    ],
    "tradeoffsAndPitfalls": [
      "编排恢复需要调度和启动时间",
      "持久状态需要专门存储协议"
    ],
    "relatedIds": [
      "pod",
      "deployment"
    ]
  },
  {
    "id": "node",
    "domainId": "runtime-observability",
    "badge": "Node 节点",
    "oneLiner": "宿主节点为容器提供受配额约束的运行资源。",
    "plainExplanation": "Node 提供 CPU、内存与网络等资源，一个节点故障会影响其上的多个 Pod。副本分散到不同节点和故障域才能降低共同失效。",
    "mechanicLink": "宿主节点提供容器需要的执行资源，一处资源吃紧便会影响同驻的分队。",
    "goPracticeTip": "Go 将容器资源限制纳入并发预算，避免按宿主机容量盲目扩张。",
    "codeSnippet": "func start(ctx context.Context, cpuBudget int, queue <-chan Job) error {\n    if cpuBudget < 1 { return ErrInvalidBudget }\n    workers := cpuBudget * 2\n    var wg sync.WaitGroup\n    for i := 0; i < workers; i++ {\n        wg.Add(1)\n        go func() { defer wg.Done(); worker(ctx, queue) }()\n    }\n    wg.Wait()\n    return ctx.Err()\n}",
    "painPoint": "宿主机故障同时带走多个副本，容器内并发又超出CPU配额。",
    "workingPrinciple": [
      "节点提供CPU、内存与网络",
      "调度按资源请求放置Pod",
      "通过故障域分散与配额限制降低影响"
    ],
    "tradeoffsAndPitfalls": [
      "同节点副本共享故障域",
      "宿主机核数与容器实际预算分别核实"
    ],
    "relatedIds": [
      "pod",
      "gmp"
    ]
  },
  {
    "id": "pod",
    "domainId": "runtime-observability",
    "badge": "Pod",
    "oneLiner": "K8s 中共同调度的一组容器。",
    "plainExplanation": "Pod 内容器共享网络命名空间等资源，通常协同完成一个服务实例的职责。Pod 可被重建，其 IP 与本地临时文件不适合作为稳定标识。",
    "mechanicLink": "共同调度的容器组成最小行动小队，共享的生命周期让它们一同进退。",
    "goPracticeTip": "Go 通过 Service 访问依赖，持久数据写入有明确持久化能力的存储。",
    "codeSnippet": "func restore(ctx context.Context) error {\n    // 以Pod组合共享网络的容器。\n    // Pod身份与地址具有临时性。\n    endpoint := os.Getenv(\"DEPENDENCY_ENDPOINT\")\n    if endpoint == \"\" {\n        return ErrMissingConfig\n    }\n    return connect(ctx, endpoint)\n}",
    "painPoint": "实例重建后地址改变，本地临时数据也随容器丢失。",
    "workingPrinciple": [
      "以Pod组合共享网络的容器",
      "通过就绪状态加入服务端点",
      "重建时从可靠存储恢复状态"
    ],
    "tradeoffsAndPitfalls": [
      "Pod身份与地址具有临时性",
      "关键状态保存到持久化系统"
    ],
    "relatedIds": [
      "service",
      "k8s-replica"
    ]
  },
  {
    "id": "deployment",
    "domainId": "runtime-observability",
    "badge": "Deployment",
    "oneLiner": "维护无状态应用副本与滚动更新。",
    "plainExplanation": "Deployment 通过副本控制器管理 Pod 数量和版本替换。发布可用性取决于就绪检查、滚动参数和资源余量。",
    "mechanicLink": "新副本就绪后逐批替换旧副本，让战线在版本交接时始终有人接力。",
    "goPracticeTip": "Go 在业务准备完成后开放就绪探针，退出先摘流再关闭依赖。",
    "codeSnippet": "func initializeAndServe(ctx context.Context) error {\n    if err := initialize(ctx); err != nil {\n        return err\n    }\n    ready.Store(true)\n    defer ready.Store(false)\n    return serve(ctx)\n}",
    "painPoint": "滚动发布期间新版本尚未就绪，旧版本已提前下线。",
    "workingPrinciple": [
      "声明副本与滚动更新预算",
      "新实例完成初始化后就绪",
      "旧实例先摘流再有界排空"
    ],
    "tradeoffsAndPitfalls": [
      "探针只检进程会过早放量",
      "回滚需要兼容已经写入的数据"
    ],
    "relatedIds": [
      "rollback",
      "warm-pool"
    ]
  },
  {
    "id": "service",
    "domainId": "runtime-observability",
    "badge": "Service",
    "oneLiner": "为动态 Pod 提供稳定访问入口。",
    "plainExplanation": "Service 将一组匹配条件的后端暴露为稳定服务地址，Endpoint 随 Pod 就绪状态变化。它不自动保证业务请求成功。",
    "mechanicLink": "稳定服务入口像固定集合点，背后的就绪分队变化时调用者仍循原路抵达。",
    "goPracticeTip": "Go 复用连接时考虑后端变更，设置连接寿命与失败重连。",
    "codeSnippet": "func fetch(req *http.Request) (*http.Response, error) {\n    // client在进程内复用，连接失败后重新发现健康端点。\n    response, err := client.Do(req)\n    if err != nil {\n        discovery.Invalidate(req.URL.Host)\n        return nil, err\n    }\n    return response, nil\n}",
    "painPoint": "后端Pod不断变化，调用方缓存旧地址后持续失败。",
    "workingPrinciple": [
      "按标签选择就绪实例",
      "暴露稳定服务入口",
      "端点变动后连接失败重建并刷新发现"
    ],
    "tradeoffsAndPitfalls": [
      "长连接可能固定旧后端",
      "稳定入口依赖底层转发与健康传播"
    ],
    "relatedIds": [
      "service-discovery",
      "load-balancing"
    ]
  },
  {
    "id": "service-identity",
    "domainId": "architecture-governance",
    "badge": "三段式服务标识",
    "oneLiner": "用稳定逻辑名称连接服务发现、权限与观测。",
    "plainExplanation": "用受控逻辑名称标识服务。注册中心维护名称到实例集合。治理策略按逻辑身份绑定。命名层次由架构约定；逻辑身份与网络地址分别校验。",
    "mechanicLink": "三段标识像节点的固定坐标，入口依此找到实例、校验通行权并汇聚观测线索。",
    "goPracticeTip": "Go 注册中心维护名称到实例集合，命名层次由架构约定。",
    "codeSnippet": "func resolve(ctx context.Context, domain, module, service string) (any, error) {\n    // 用受控逻辑名称标识服务。\n    // 命名层次由架构约定。\n    identity := ServiceIdentity{Domain: domain, Module: module, Service: service}\n    if err := identity.Validate(); err != nil {\n        return err\n    }\n    return registry.Resolve(ctx, identity)\n}",
    "painPoint": "直接用实例地址配置依赖，扩缩容后路由与权限规则失配。",
    "workingPrinciple": [
      "用受控逻辑名称标识服务",
      "注册中心维护名称到实例集合",
      "治理策略按逻辑身份绑定"
    ],
    "tradeoffsAndPitfalls": [
      "命名层次由架构约定",
      "逻辑身份与网络地址分别校验"
    ],
    "relatedIds": [
      "service-discovery",
      "rpc"
    ]
  },
  {
    "id": "service-discovery",
    "domainId": "architecture-governance",
    "badge": "服务发现",
    "oneLiner": "把逻辑服务解析为当前可用实例。",
    "plainExplanation": "Consul、DNS 或编排平台可提供发现能力，健康信息可能滞后。客户端还需处理地址更新、空实例和连接失败。",
    "mechanicLink": "注册中心更新健康实例名单，领航员据此找到当前能够接单的分队。",
    "goPracticeTip": "Go 更新实例列表时原子替换快照，空列表返回明确不可用错误。",
    "codeSnippet": "func discover(ctx context.Context, service string) error {\n    endpoints, err := discovery.Resolve(ctx, service)\n    if err != nil {\n        return err\n    }\n    if len(endpoints) == 0 {\n        return ErrUnavailable\n    }\n    return call(ctx, endpoints[0])\n}",
    "painPoint": "实例已经下线，客户端还在向旧地址发送请求。",
    "workingPrinciple": [
      "查询或订阅健康端点集合",
      "原子发布新列表并更新连接选择",
      "空列表及时返回不可用"
    ],
    "tradeoffsAndPitfalls": [
      "健康变化存在传播延迟",
      "缓存列表需要有效期和更新失败策略"
    ],
    "relatedIds": [
      "service",
      "load-balancing"
    ]
  },
  {
    "id": "rpc",
    "domainId": "gateway-boundary",
    "badge": "RPC",
    "oneLiner": "按接口契约跨网络调用，并处理部分失败。",
    "plainExplanation": "RPC 隐藏部分编码和传输细节，却仍会发生超时、部分失败和响应丢失。写入超时的结果可能未知，不能当成本地函数重调。",
    "mechanicLink": "一次接口调用越过进程边界发出指令，调用凭据帮助追踪远处的执行结果。",
    "goPracticeTip": "Go 沿链路传递 Context，重试写操作前先建立幂等契约。",
    "codeSnippet": "func invoke(ctx context.Context, request Request) (Response, error) {\n    callCtx, cancel := context.WithTimeout(ctx, callBudget)\n    defer cancel()\n    response, err := client.Invoke(callCtx, request)\n    if err != nil {\n        return Response{}, classifyCallError(err)\n    }\n    return response, nil\n}",
    "painPoint": "调用看似本地函数，网络超时后却无法确认远端是否已写入。",
    "workingPrinciple": [
      "用接口契约编码请求",
      "传递Context和总截止时间",
      "区分业务拒绝、传输故障与未知结果"
    ],
    "tradeoffsAndPitfalls": [
      "序列化类型仍需语义校验",
      "写操作重试沿用稳定请求键"
    ],
    "relatedIds": [
      "idl",
      "idempotency"
    ]
  },
  {
    "id": "idl",
    "domainId": "gateway-boundary",
    "badge": "Thrift 与 IDL",
    "oneLiner": "定义稳定字段编号及可选性，生成双方类型与协议代码。",
    "plainExplanation": "Thrift 可根据接口描述生成类型和调用代码，RPC 是更广泛的远程调用概念。字段编号、可选性和默认值影响跨版本兼容。",
    "mechanicLink": "IDL 蓝图印将接口契约铸成调用代码，施放指令因而少耗一分算力。",
    "goPracticeTip": "Go 审查生成差异并验证新旧客户端互通，生成类型进入业务前仍需语义校验。",
    "codeSnippet": "func get(ctx context.Context, id int64) (*Response, error) {\n    // 定义稳定字段编号及可选性。\n    // 重用旧字段编号可能破坏协议。\n    req := &GetRequest{ID: id}\n    if err := validateRequest(req); err != nil {\n        return nil, err\n    }\n    return generatedClient.Get(ctx, req)\n}",
    "painPoint": "客户端和服务端独立发布后，字段解释不同导致兼容故障。",
    "workingPrinciple": [
      "定义稳定字段编号及可选性",
      "生成双方类型与协议代码",
      "发布前验证新旧版本互通"
    ],
    "tradeoffsAndPitfalls": [
      "重用旧字段编号可能破坏协议",
      "默认值变更也会影响语义"
    ],
    "relatedIds": [
      "rpc",
      "dirty-request"
    ]
  },
  {
    "id": "rpc-wrapper",
    "domainId": "architecture-governance",
    "badge": "一站式 RPC 封装",
    "oneLiner": "生成强类型调用入口，统一注入发现、观测和超时。",
    "plainExplanation": "基于 IDL 自动生成强类型客户端与服务端脚手架，将服务发现、超时重试、熔断限流与链路追踪统一接入。业务侧通过一行客户端调用完成跨服务通信，治理参数按服务和方法配置；重试遵守总时长预算，写操作按幂等契约决定是否重试。",
    "mechanicLink": "生成客户端与治理能力汇入一次调用，一键便将指令送达目标。",
    "goPracticeTip": "Go 在封装接口中保留 Context 与可识别错误，写操作明确重试策略。",
    "codeSnippet": "func call(ctx context.Context, req Request) (any, error) {\n    // 生成强类型调用入口。\n    // 封装保留Context和原始错误语义。\n    result, err := client.Call(ctx, req)\n    if errors.Is(err, ErrBusinessConflict) {\n        return resolveConflict(result)\n    }\n    return result, err\n}",
    "painPoint": "每个调用点自配重试超时，叠加后总延迟失控。",
    "workingPrinciple": [
      "生成强类型调用入口",
      "统一注入发现、观测和超时",
      "按方法声明重试与错误分类"
    ],
    "tradeoffsAndPitfalls": [
      "封装保留Context和原始错误语义",
      "通用默认值需要符合具体方法契约"
    ],
    "relatedIds": [
      "rpc",
      "retry-backoff"
    ]
  },
  {
    "id": "generic-rpc",
    "domainId": "gateway-boundary",
    "badge": "泛化 RPC",
    "oneLiner": "用运行时协议描述调用多个接口。",
    "plainExplanation": "泛化调用常用于调试与集成工具，可减少为每个接口编译客户端的需要。它仍必须满足协议、鉴权和字段约束。",
    "mechanicLink": "运行时解析接口契约，诊断重炮锁定目标后带回处置线索。",
    "goPracticeTip": "Go 工具限制可调用接口与方法，校验输入并审计写操作。",
    "codeSnippet": "func debug(ctx context.Context, method string, raw []byte) error {\n    if !allowed(method) {\n        return ErrForbidden\n    }\n    payload, err := validatePayload(schema, raw)\n    if err != nil {\n        return err\n    }\n    return generic.Invoke(ctx, method, payload)\n}",
    "painPoint": "调试工具可调用任意方法，写接口缺少授权和输入约束。",
    "workingPrinciple": [
      "按接口描述构造运行时请求",
      "限制允许服务与方法",
      "校验权限、输入并审计副作用"
    ],
    "tradeoffsAndPitfalls": [
      "运行时缺少编译期类型检查",
      "生产写入需要明确的调用权限"
    ],
    "relatedIds": [
      "idl",
      "api-gateway"
    ]
  },
  {
    "id": "service-mesh",
    "domainId": "architecture-governance",
    "badge": "Service Mesh",
    "oneLiner": "将公共通信策略放入独立治理层。",
    "plainExplanation": "Istio 等服务网格常结合 Envoy 代理管理流量、安全与观测。额外转发会消耗资源，多层重试与超时必须协调。",
    "mechanicLink": "边车代理贴身承接入口治理，为业务节点拦下第一波冲击。",
    "goPracticeTip": "Go 应用与代理使用同一总预算，验证关闭阶段的连接排空。",
    "codeSnippet": "func callBudget(ctx context.Context, deadline time.Time) error {\n    remaining := time.Until(deadline)\n    if remaining <= 0 {\n        return context.DeadlineExceeded\n    }\n    callCtx, cancel := context.WithTimeout(ctx, remaining)\n    defer cancel()\n    return call(callCtx)\n}",
    "painPoint": "应用与代理分别重试，同一次失败导致多倍请求。",
    "workingPrinciple": [
      "代理承接连接与身份治理",
      "应用传递总调用预算",
      "联合观测代理排队及服务耗时"
    ],
    "tradeoffsAndPitfalls": [
      "额外转发消耗CPU与延迟",
      "超时、重试和排空由两层共同约定"
    ],
    "relatedIds": [
      "sidecar",
      "rpc-wrapper"
    ]
  },
  {
    "id": "sidecar",
    "domainId": "architecture-governance",
    "badge": "Sidecar 边车",
    "oneLiner": "与应用实例共同部署的辅助进程或容器。",
    "plainExplanation": "边车可负责代理、日志等职责，与应用共享部分生命周期。边车和服务网格是不同层次概念，服务网格也有其他部署方式。",
    "mechanicLink": "辅助进程贴身部署，为同队业务承担流量转发、日志收集或退出排空。",
    "goPracticeTip": "Go 退出时等待代理排空与日志刷新，探针区分各组件状态。",
    "codeSnippet": "func stop(ctx context.Context) error {\n    // 同Pod运行辅助容器。\n    // 共享网络也共享部分故障域。\n    ready.Store(false)\n    if err := drainRequests(ctx); err != nil {\n        return err\n    }\n    return flushLogs(ctx)\n}",
    "painPoint": "应用已经退出，代理或日志进程尚未排空导致连接和日志丢失。",
    "workingPrinciple": [
      "同Pod运行辅助容器",
      "各组件暴露独立就绪状态",
      "按顺序停止接入、排空并刷新日志"
    ],
    "tradeoffsAndPitfalls": [
      "共享网络也共享部分故障域",
      "终止顺序需验证平台实际行为"
    ],
    "relatedIds": [
      "service-mesh",
      "rollback"
    ]
  },
  {
    "id": "serverless",
    "domainId": "architecture-governance",
    "badge": "Serverless",
    "oneLiner": "按平台契约运行代码并动态管理资源。",
    "plainExplanation": "平台承担部分部署与扩缩容工作，业务仍需管理状态、幂等与配额。冷启动和实例回收要求任务边界清楚。",
    "mechanicLink": "按需唤起的短生命周期实例蜂拥补位，将扩容预算压向这一轮攻势。",
    "goPracticeTip": "Go 避免依赖实例内存保存唯一状态，响应返回前完成关键持久化。",
    "codeSnippet": "func finish(ctx context.Context, requestID string, result Result) error {\n    // 请求进入前建立幂等标识。\n    // 冷启动影响尾延迟。\n    if err := persistResult(ctx, requestID, result); err != nil {\n        return err\n    }\n    return respond(result)\n}",
    "painPoint": "实例随时回收，内存中的唯一状态和未完成任务一同丢失。",
    "workingPrinciple": [
      "请求进入前建立幂等标识",
      "关键结果持久化后返回",
      "后台任务交给可靠队列恢复"
    ],
    "tradeoffsAndPitfalls": [
      "冷启动影响尾延迟",
      "实例并发和下游额度需要一起限制"
    ],
    "relatedIds": [
      "idempotency",
      "kafka"
    ]
  },
  {
    "id": "dynamic-config",
    "domainId": "architecture-governance",
    "badge": "动态配置中心",
    "oneLiner": "命名空间隔离配置，灰度推送与监听热更新按版本生效。",
    "plainExplanation": "按独立命名空间管理线上参数，以版本快照分发配置，支持按实例或流量标签灰度推送、版本回滚与进程内监听热更新，避免为修改配置重新发版。监听端先解析校验完整配置，再原子替换只读快照；请求固定读取同一版本，并观测各实例的生效进度。",
    "mechanicLink": "新参数沿监听通道即时生效，如为在场节点拨高性能档位。",
    "goPracticeTip": "Go 在边界解析完整配置后原子替换快照，请求内固定使用同一版本。",
    "codeSnippet": "func replace(raw []byte) error {\n    next, err := parseAndValidate(raw)\n    if err != nil {\n        return err\n    }\n    current.Store(next)\n    return nil\n}",
    "painPoint": "多个字段逐个热更新，同一个请求读到混合版本。",
    "workingPrinciple": [
      "边界解析并完整校验新配置",
      "一次原子发布只读版本",
      "请求开始固定快照并记录版本"
    ],
    "tradeoffsAndPitfalls": [
      "失效配置保留上一已验证版本",
      "灰度生效进度与回滚都需要观测"
    ],
    "relatedIds": [
      "in-memory-atomic-view",
      "replica-canary-publish"
    ]
  },
  {
    "id": "lane",
    "domainId": "architecture-governance",
    "badge": "泳道隔离",
    "oneLiner": "沿调用链传播受控标签，隔离验证流量与数据。",
    "plainExplanation": "入口为验证流量附加受控染色标记，标记沿 HTTP、RPC 与异步消息传播，路由层优先选择对应泳道实例。泳道内使用独立数据、消息消费组与外部依赖，支付或通知等副作用转向受控实现；缺少对应实例时按明确策略拒绝或回退，避免验证流量误入线上写链路。",
    "mechanicLink": "染色标记指引巡逻兵走专属链路，在隔离泳道中稳步推进。",
    "goPracticeTip": "Go 明确允许传播的标记，异步任务使用专用测试数据与受控依赖。",
    "codeSnippet": "func isolated(ctx context.Context, r *http.Request) error {\n    laneID, err := validateLaneHeader(r.Header)\n    if err != nil {\n        return err\n    }\n    ctx = withLane(ctx, laneID)\n    return callIsolatedDependency(ctx)\n}",
    "painPoint": "验证流量误用共享数据库或真实外部依赖，产生线上副作用。",
    "workingPrinciple": [
      "入口校验受控流量标签",
      "沿RPC和消息传播路由上下文",
      "数据、消费组与依赖一起隔离"
    ],
    "tradeoffsAndPitfalls": [
      "仅服务实例隔离覆盖范围有限",
      "缺少泳道后端时执行明确路由策略"
    ],
    "relatedIds": [
      "environment",
      "resource-isolation"
    ]
  },
  {
    "id": "rollback",
    "domainId": "runtime-observability",
    "badge": "摘流与回滚",
    "oneLiner": "停止新流量，再处理在途任务与版本替换。",
    "plainExplanation": "摘流使实例不再接收新请求，回滚恢复已知版本。已经写入的数据、消息和数据库结构需要兼容与恢复方案。",
    "mechanicLink": "先摘流再撤回异常版本，整备后的节点轻装重返战场。",
    "goPracticeTip": "Go 设置优雅退出截止时间，等待在途任务并核对旧版本的数据兼容性。",
    "codeSnippet": "func drain(server *http.Server) error {\n    // 先取消就绪并停止接收新请求。\n    // 已提交写入需要独立恢复方案。\n    ready.Store(false)\n    ctx, cancel := context.WithTimeout(context.Background(), drainBudget)\n    defer cancel()\n    return server.Shutdown(ctx)\n}",
    "painPoint": "回滚镜像后仍有旧连接和新格式数据，故障继续发生。",
    "workingPrinciple": [
      "先取消就绪并停止接收新请求",
      "给在途任务有界排空时间",
      "恢复已验证版本并核对数据兼容"
    ],
    "tradeoffsAndPitfalls": [
      "已提交写入需要独立恢复方案",
      "强杀可能打断未持久化任务"
    ],
    "relatedIds": [
      "deployment",
      "sigkill"
    ]
  },
  {
    "id": "go-goroutine",
    "domainId": "concurrency-consistency",
    "badge": "Goroutine",
    "oneLiner": "由运行时调度轻量任务，并明确退出与资源预算。",
    "plainExplanation": "Goroutine 由 Go 运行时调度，栈可按需要增长。任务会占用内存和依赖资源，无界创建可能导致排队与泄漏。",
    "mechanicLink": "小栈启动的协程轻装上阵，用微薄算力换取迅速出击。",
    "goPracticeTip": "Go 启动前指定退出条件、并发预算与错误处理责任。",
    "codeSnippet": "func start(ctx context.Context, jobs <-chan Job) {\n    go func() {\n        select {\n        case <-ctx.Done(): return\n        case job := <-jobs: handle(job)\n        }\n    }()\n}",
    "painPoint": "每次请求启动后台协程，调用结束后任务仍长期存活。",
    "workingPrinciple": [
      "启动前明确任务所有者与预算",
      "把Context传到所有阻塞点",
      "任务结束报告结果并释放资源"
    ],
    "tradeoffsAndPitfalls": [
      "协程轻量但仍占栈与依赖",
      "启动动作需要配套取消和回收"
    ],
    "relatedIds": [
      "context",
      "goroutine-leak"
    ]
  },
  {
    "id": "goroutine-leak",
    "domainId": "runtime-observability",
    "badge": "协程泄漏",
    "oneLiner": "缺少退出路径的阻塞任务持续占用运行资源。",
    "plainExplanation": "无人接收的发送、无期限等待和退出条件缺失都可能留下协程。协程持有引用还会让相关对象持续存活。",
    "mechanicLink": "失去退出路径的协程滞留后方，不断占去新任务所需的资源与位置。",
    "goPracticeTip": "Go 为每个阻塞点提供取消出口，结合协程数趋势与堆栈定位。",
    "codeSnippet": "func publish(ctx context.Context, out chan<- Result, value Result) error {\n    if err := ctx.Err(); err != nil {\n        return err\n    }\n    select {\n    case out <- value:\n        return nil\n    case <-ctx.Done():\n        return ctx.Err()\n    }\n}",
    "painPoint": "服务空闲后协程数量仍持续增长，堆内存也难以下降。",
    "workingPrinciple": [
      "用协程数趋势发现异常",
      "采集堆栈定位无人接收或无限等待",
      "为阻塞点补上取消出口并验证回收"
    ],
    "tradeoffsAndPitfalls": [
      "GC保留仍被协程引用的对象",
      "只增加通道缓冲会延后问题暴露"
    ],
    "relatedIds": [
      "pprof",
      "channel"
    ]
  },
  {
    "id": "gmp",
    "domainId": "concurrency-consistency",
    "badge": "GMP 调度",
    "oneLiner": "G表达可调度协程，M持有P执行Go代码。",
    "plainExplanation": "运行时把可运行的 G 分配给持有 P 的 M，并通过队列和工作窃取等机制调度。GOMAXPROCS 约束 Go 代码并行执行能力，业务任务池另有职责。",
    "mechanicLink": "调度器把可运行协程交给空闲执行资源，随队派出一名轻兵。",
    "goPracticeTip": "Go 根据容器 CPU 配额设置并行度，观察调度延迟后再调优。",
    "codeSnippet": "func measured(ctx context.Context, parallelism int) error {\n    // 基准进程独占运行，避免并发修改全局并行度。\n    if parallelism < 1 {\n        return ErrInvalidParallelism\n    }\n    previous := runtime.GOMAXPROCS(parallelism)\n    defer runtime.GOMAXPROCS(previous)\n    return runMeasuredWorkload(ctx)\n}",
    "painPoint": "CPU配额很小却创建大量可运行任务，调度等待占满延迟。",
    "workingPrinciple": [
      "G表达可调度协程",
      "M持有P执行Go代码",
      "运行队列和工作窃取分配可运行G"
    ],
    "tradeoffsAndPitfalls": [
      "GOMAXPROCS限制Go代码并行度",
      "阻塞调用和业务工作池还有独立预算"
    ],
    "relatedIds": [
      "concurrency-parallelism",
      "concurrency-budget"
    ]
  },
  {
    "id": "concurrency-budget",
    "domainId": "concurrency-consistency",
    "badge": "并发预算",
    "oneLiner": "同时执行的任务应匹配本机和下游容量。",
    "plainExplanation": "并发重叠等待时间，却也占用栈、连接与队列。超过容量可能增加延迟而不再增加有效吞吐。",
    "mechanicLink": "集中启动的协程涌向前线，眼前的爆发占用了下一轮资源。",
    "goPracticeTip": "Go 使用有界工作队列或信号量，等待预算也应响应取消。",
    "codeSnippet": "func limited(ctx context.Context) error {\n    select {\n    case permits <- struct{}{}: defer func() { <-permits }()\n    case <-ctx.Done():\n        return ctx.Err()\n    }\n    return work(ctx)\n}",
    "painPoint": "下游只容纳少量连接，无界任务把等待队列堆到超时。",
    "workingPrinciple": [
      "按依赖容量分配并发许可",
      "获取许可时响应取消",
      "调用结束释放并记录饱和度"
    ],
    "tradeoffsAndPitfalls": [
      "并发额度与每秒速率分别衡量",
      "许可等待也消耗请求总预算"
    ],
    "relatedIds": [
      "rate-limit",
      "resource-isolation"
    ]
  },
  {
    "id": "channel",
    "domainId": "concurrency-consistency",
    "badge": "Channel",
    "oneLiner": "明确发送、接收和关闭所有权，收发同时监听取消。",
    "plainExplanation": "无缓冲通道需要收发会合，有缓冲通道满时发送仍会阻塞。关闭和消费责任要明确，关闭后继续发送会触发程序错误。",
    "mechanicLink": "通道接通任务交接，让各自为战的节点持续协同出击。",
    "goPracticeTip": "Go 通常由发送方关闭通道，接收用 ok 判断结束，阻塞发送监听取消。",
    "codeSnippet": "func receive(ctx context.Context, ch <-chan Job) error {\n    select {\n    case job, ok := <-ch:\n        if !ok {\n            return nil\n        }\n        return consume(ctx, job)\n    case <-ctx.Done():\n        return ctx.Err()\n    }\n}",
    "painPoint": "接收者提前退出，发送协程永久阻塞并保留大对象。",
    "workingPrinciple": [
      "明确发送、接收和关闭所有权",
      "收发同时监听取消",
      "接收检查ok以判断正常结束"
    ],
    "tradeoffsAndPitfalls": [
      "关闭后发送会触发程序错误",
      "缓冲大小需要按流量与内存预算设定"
    ],
    "relatedIds": [
      "context",
      "goroutine-leak"
    ]
  },
  {
    "id": "context",
    "domainId": "concurrency-consistency",
    "badge": "Context 取消",
    "oneLiner": "传递停止信号，任务主动响应后才结束。",
    "plainExplanation": "父 Context 取消会关闭派生 Context 的 Done 通道，协程必须主动监听或使用支持 Context 的函数。它不会强行终止协程，值也应仅保存请求范围信息。",
    "mechanicLink": "取消信号沿父子任务链扩散，一道指令让整列任务收工。",
    "goPracticeTip": "Go 派生超时后 defer cancel，数据库与 RPC 调用沿用上游 Context。",
    "codeSnippet": "func query(ctx context.Context, id int64) (Row, error) {\n    callCtx, cancel := context.WithTimeout(ctx, 100*time.Millisecond)\n    defer cancel()\n    row := db.QueryRowContext(callCtx,\n        \"SELECT name FROM records WHERE id=?\", id)\n    var result Row\n    if err := row.Scan(&result.Name); err != nil { return Row{}, err }\n    return result, nil\n}",
    "painPoint": "接口已返回超时，数据库与后台协程还在继续执行。",
    "workingPrinciple": [
      "从父Context派生子预算",
      "阻塞操作监听Done或使用支持Context的API",
      "任务结束调用cancel释放资源"
    ],
    "tradeoffsAndPitfalls": [
      "取消需要任务主动响应",
      "Context只携带请求范围元数据"
    ],
    "relatedIds": [
      "channel",
      "rpc"
    ]
  },
  {
    "id": "waitgroup",
    "domainId": "concurrency-consistency",
    "badge": "WaitGroup",
    "oneLiner": "负责等待任务完成，启动和错误传播另行处理。",
    "plainExplanation": "WaitGroup 计数归零时等待者继续执行，它负责等待而不负责调度。任务取消和错误聚合需要单独设计。",
    "mechanicLink": "所有前置任务到齐才开启协同门，集结后的队伍一同推进。",
    "goPracticeTip": "Go 使用 Add/Done 模式时先 Add 再启动协程，使用后避免复制。",
    "codeSnippet": "func parallel(ctx context.Context, jobs []Job) []error {\n    var wg sync.WaitGroup\n    errs := make([]error, len(jobs))\n    for i, job := range jobs {\n        wg.Add(1)\n        go func(i int, job Job) {\n            defer wg.Done()\n            errs[i] = execute(ctx, job)\n        }(i, job)\n    }\n    wg.Wait()\n    return errs\n}",
    "painPoint": "主流程提前返回，子任务尚未完成或错误无人接收。",
    "workingPrinciple": [
      "启动前增加计数",
      "每个子任务defer递减",
      "主流程等待归零后消费已收集结果"
    ],
    "tradeoffsAndPitfalls": [
      "等待与取消分开设计",
      "已使用的WaitGroup保持指针共享"
    ],
    "relatedIds": [
      "go-goroutine",
      "context"
    ]
  },
  {
    "id": "gc",
    "domainId": "runtime-observability",
    "badge": "Go GC 与 STW",
    "oneLiner": "大部分回收工作并发执行，阶段切换存在短暂停顿。",
    "plainExplanation": "Go GC 大部分回收工作与业务并发执行，识别存活对象并回收无用内存；STW 是暂停用户 Go 代码以协调标记等阶段切换的短暂区间。分析回收成本时分别观察总 CPU、堆占用、分配速率与暂停分布。",
    "mechanicLink": "STW 阶段按下全场暂停键，敌方攻势随之凝固一瞬。",
    "goPracticeTip": "Go 先定位分配与存活堆，再调整内存预算，预留非 Go 堆资源。",
    "codeSnippet": "func gcStats() {\n    var stats runtime.MemStats\n    runtime.ReadMemStats(&stats)\n    observeHeap(stats.HeapAlloc)\n    observeHeapObjects(stats.HeapObjects)\n    observeTotalAllocation(stats.TotalAlloc)\n    observeGCCycles(uint64(stats.NumGC))\n    observePauseTotal(stats.PauseTotalNs)\n}",
    "painPoint": "大量临时对象提高回收CPU，堆增长同时推高尾延迟。",
    "workingPrinciple": [
      "分配后追踪仍可达对象",
      "并发标记和清扫回收无用内存",
      "阶段切换使用短暂STW协调"
    ],
    "tradeoffsAndPitfalls": [
      "优化先看分配与存活堆",
      "内存预算还要预留栈及非Go堆开销"
    ],
    "relatedIds": [
      "pprof",
      "pool-reuse"
    ]
  },
  {
    "id": "pool-reuse",
    "domainId": "runtime-observability",
    "badge": "工作池复用",
    "oneLiner": "固定worker数量，有界队列分配工作。",
    "plainExplanation": "固定工作者处理有界队列，可限制并发并复用业务资源。队列满时应拒绝或限时等待，关闭时需要排空或取消策略。",
    "mechanicLink": "工作池转动复用轮，让反复派出的任务少付一份准备成本。",
    "goPracticeTip": "Go 使用固定 worker 数与队列上限，别为每个积压任务另起协程。",
    "codeSnippet": "func worker(ctx context.Context, jobs <-chan Job) error {\n    for {\n        select {\n        case <-ctx.Done(): return ctx.Err()\n        case job, ok := <-jobs:\n            if !ok { return nil }\n            if err := handle(ctx, job); err != nil { report(job.ID, err) }\n        }\n    }\n}",
    "painPoint": "任务峰值创建大量协程，之后资源回收慢且延迟波动。",
    "workingPrinciple": [
      "固定worker数量",
      "有界队列分配工作",
      "停止接入后按期限排空或取消"
    ],
    "tradeoffsAndPitfalls": [
      "队列长期积压需要拒绝策略",
      "池内任务要隔离错误并遵守取消"
    ],
    "relatedIds": [
      "concurrency-budget",
      "channel"
    ]
  },
  {
    "id": "hertz",
    "domainId": "gateway-boundary",
    "badge": "Hertz HTTP 框架",
    "oneLiner": "提供 HTTP 服务与中间件组织能力。",
    "plainExplanation": "Hertz 可用于构建 Go HTTP 接入服务，中间件承载认证、日志和限流等公共逻辑。框架并不会自动补齐业务鉴权与输入契约。",
    "mechanicLink": "HTTP 网关守住入口，所有来袭请求先过它的校验关。",
    "goPracticeTip": "Go 处理器先完成解析、身份与权限校验，再调用业务接口。",
    "codeSnippet": "func handle(ctx context.Context, input Input) (Output, error) {\n    if err := validate(input); err != nil {\n        return Output{}, err\n    }\n    if err := authorize(ctx, input.ResourceID); err != nil {\n        return Output{}, err\n    }\n    return service.Execute(ctx, input)\n}",
    "painPoint": "HTTP框架成功解析请求，后续权限或语义错误仍可能进入写入。",
    "workingPrinciple": [
      "处理器限制输入体积并解析",
      "公共中间件提取可信身份",
      "授权后调用领域接口并分类错误"
    ],
    "tradeoffsAndPitfalls": [
      "框架代管传输职责",
      "资源级权限与状态约束由应用校验"
    ],
    "relatedIds": [
      "http",
      "dirty-request"
    ]
  },
  {
    "id": "kitex",
    "domainId": "runtime-observability",
    "badge": "Kitex RPC 框架",
    "oneLiner": "以生成接口组织远程调用，统一传播超时与错误。",
    "plainExplanation": "Kitex 提供 RPC 客户端与服务端能力，接口依然承受网络超时和部分失败。连接管理和治理配置要结合实际依赖预算。",
    "mechanicLink": "一次定向 RPC 越过服务边界，入场即向目标发出精准指令。",
    "goPracticeTip": "Go 传递 Context，区分业务错误与传输错误，写入重试保持幂等。",
    "codeSnippet": "func invoke(ctx context.Context, req *Request) (*Response, error) {\n    // 传入Context与生成请求。\n    // 写入超时需要查明结果。\n    resp, err := client.Get(ctx, req)\n    if err != nil {\n        return nil, classifyRPCError(err)\n    }\n    return validateResponse(resp)\n}",
    "painPoint": "RPC请求类型合法，网络失败和远端业务拒绝却被混为重试。",
    "workingPrinciple": [
      "传入Context与生成请求",
      "根据方法契约配置超时",
      "分别处理业务冲突和传输故障"
    ],
    "tradeoffsAndPitfalls": [
      "写入超时需要查明结果",
      "重试总预算覆盖发现与连接等待"
    ],
    "relatedIds": [
      "rpc",
      "idl"
    ]
  },
  {
    "id": "netpoll",
    "domainId": "runtime-observability",
    "badge": "Netpoll 网络库",
    "oneLiner": "通过 I/O 多路复用处理连接就绪事件。",
    "plainExplanation": "非阻塞网络处理可以高效管理许多连接，业务 CPU 与内存开销仍存在。回调里长时间阻塞会拖慢其他连接处理。",
    "mechanicLink": "就绪连接唤醒反应器，迅速出击的同时接回下一份任务。",
    "goPracticeTip": "Go 保持网络回调简短，将耗时工作放入有界任务队列。",
    "codeSnippet": "func dispatch(decoded Request) error {\n    // 事件循环感知连接就绪。\n    // 异步网络提高连接管理效率。\n    select {\n    case workQueue <- decoded:\n        return nil\n    default: return ErrBusy\n    }\n}",
    "painPoint": "网络回调执行耗时计算，其他连接事件无法及时处理。",
    "workingPrinciple": [
      "事件循环感知连接就绪",
      "快速读取解码并检查边界",
      "把耗时任务投递到有界工作队列"
    ],
    "tradeoffsAndPitfalls": [
      "异步网络提高连接管理效率",
      "业务CPU和队列容量仍需限制"
    ],
    "relatedIds": [
      "tcp",
      "pool-reuse"
    ]
  },
  {
    "id": "sonic",
    "domainId": "runtime-observability",
    "badge": "Sonic JSON 库",
    "oneLiner": "利用 JIT 与 SIMD 等技术优化序列化。",
    "plainExplanation": "Sonic 的优化收益受平台、版本、选项和输入结构影响，某些路径减少复制。引用原始缓冲区也可能延长大块内存存活。",
    "mechanicLink": "公共 JSON 热路径提速，省下的算力化作整支队伍的攻势。",
    "goPracticeTip": "Go 使用真实负载比较 CPU、分配与兼容性，确认[]byte 切片的所有权。",
    "codeSnippet": "func encode(value any) error {\n    // 用真实输入比较编码成本。\n    // 基准收益依赖平台和负载。\n    body, err := sonic.Marshal(value)\n    if err != nil {\n        return err\n    }\n    return writeResponse(body)\n}",
    "painPoint": "高频JSON编解码占用CPU，零拷贝引用又留住大缓冲区。",
    "workingPrinciple": [
      "用真实输入比较编码成本",
      "核实选项和类型兼容",
      "明确解码结果对原始缓冲的所有权"
    ],
    "tradeoffsAndPitfalls": [
      "基准收益依赖平台和负载",
      "引用大缓冲会增加存活堆"
    ],
    "relatedIds": [
      "high-performance",
      "gc"
    ]
  },
  {
    "id": "kafka",
    "domainId": "architecture-governance",
    "badge": "Kafka 消息队列",
    "oneLiner": "按键将事件写入分区，消费者幂等落业务结果。",
    "plainExplanation": "同消费组协作分配分区，顺序保证通常限于分区内。失败重试可能重复处理，消费进度与业务副作用需协调。",
    "mechanicLink": "消费组接过队列里的下一条消息，入场便带来一份待办情报。",
    "goPracticeTip": "Go 消费成功后确认进度，业务写入用唯一事件键去重。",
    "codeSnippet": "func consume(ctx context.Context, message Message) error {\n    // 按键将事件写入分区。\n    // 顺序通常在分区内成立。\n    if err := applyOnce(ctx, message.ID, message.Value); err != nil {\n        return err\n    }\n    return commitOffset(ctx, message)\n}",
    "painPoint": "消费写入成功但确认丢失，重新消费又重复执行副作用。",
    "workingPrinciple": [
      "按键将事件写入分区",
      "消费者幂等落业务结果",
      "完成后提交消费进度并观测积压"
    ],
    "tradeoffsAndPitfalls": [
      "顺序通常在分区内成立",
      "重平衡与失败重试可能重复消费"
    ],
    "relatedIds": [
      "idempotency",
      "load-shedding"
    ]
  },
  {
    "id": "pprof",
    "domainId": "runtime-observability",
    "badge": "pprof 性能画像",
    "oneLiner": "用采样定位 CPU、内存与阻塞热点。",
    "plainExplanation": "累计分配量反映分配压力，存活堆反映仍被引用的内存。画像需要结合负载与采样条件比较，诊断入口也要限制访问。",
    "mechanicLink": "探针匣揭开内存消耗的去向，为每个节点找回一份生存余量。",
    "goPracticeTip": "Go 在受控环境采集 heap，比较优化前后同一负载的画像。",
    "codeSnippet": "func heap(outputPath string) error {\n    file, err := os.Create(outputPath)\n    if err != nil {\n        return err\n    }\n    defer file.Close()\n    return pprof.WriteHeapProfile(file)\n}",
    "painPoint": "只看到内存上涨，分不清是频繁分配还是引用泄漏。",
    "workingPrinciple": [
      "在受控入口采集相同负载画像",
      "区分累计分配和存活堆",
      "对比调用栈后修复并重新测量"
    ],
    "tradeoffsAndPitfalls": [
      "采样具有成本与误差",
      "诊断入口限制访问并保护数据"
    ],
    "relatedIds": [
      "gc",
      "goroutine-leak"
    ]
  },
  {
    "id": "sigkill",
    "domainId": "runtime-observability",
    "badge": "SIGKILL 强杀",
    "oneLiner": "进程立即终止，无法执行应用收尾。",
    "plainExplanation": "类 Unix 系统的 SIGKILL 无法被应用捕获或忽略，defer 和优雅退出没有执行机会。数据安全需靠事务、持久化与恢复协议。",
    "mechanicLink": "SIGKILL 斩断进程生命，目标当即退出战场。",
    "goPracticeTip": "Go 对普通终止信号做有界退出，重启时恢复未完成任务。",
    "codeSnippet": "func recoverPending(ctx context.Context) error {\n    pending, err := loadPending(ctx)\n    if err != nil {\n        return err\n    }\n    for _, task := range pending {\n        if err := resumeOnce(ctx, task); err != nil {\n        return err\n    }\n    }\n    return nil\n}",
    "painPoint": "实例被强制终止，defer未执行，内存任务和锁清理丢失。",
    "workingPrinciple": [
      "关键步骤先记录持久状态",
      "重启扫描未完成任务",
      "按幂等与租约规则继续或补偿"
    ],
    "tradeoffsAndPitfalls": [
      "SIGKILL无法被应用捕获",
      "正确恢复依赖事务与任务日志"
    ],
    "relatedIds": [
      "rollback",
      "compensation"
    ]
  },
  {
    "id": "k8s-replica",
    "domainId": "runtime-observability",
    "badge": "K8s 副本集",
    "oneLiner": "声明期望副本数量，跨故障域分散实例。",
    "plainExplanation": "副本数不足会触发新 Pod 创建，但调度、启动和就绪需要时间。副本分散与存储策略决定实际容错范围。",
    "mechanicLink": "控制器追平期望副本数，倒下一台便有接替者重返战线。",
    "goPracticeTip": "Go 服务保持启动可重复，初始化失败明确退出而不是带病就绪。",
    "codeSnippet": "func boot(ctx context.Context) error {\n    // 声明期望副本数量。\n    // 重建速度受调度和初始化影响。\n    if err := initialize(ctx); err != nil {\n        return fmt.Errorf(\"initialize service: %w\", err)\n    }\n    return serve(ctx)\n}",
    "painPoint": "多个副本同时落在同一节点，节点故障造成全部实例退出。",
    "workingPrinciple": [
      "声明期望副本数量",
      "跨故障域分散实例",
      "副本不足时重建并等待就绪"
    ],
    "tradeoffsAndPitfalls": [
      "重建速度受调度和初始化影响",
      "副本共享的存储仍需容灾"
    ],
    "relatedIds": [
      "node",
      "deployment"
    ]
  },
  {
    "id": "environment",
    "domainId": "architecture-governance",
    "badge": "环境隔离",
    "oneLiner": "测试路由、数据和副作用应处于同一范围。",
    "plainExplanation": "仅隔离服务实例仍可能写入共享数据库或发送真实通知。验证环境要覆盖依赖、消息、凭据和外部副作用。",
    "mechanicLink": "隔离实例连同数据、消息与外部动作一起分开，让验证小队在自己的阵地演练。",
    "goPracticeTip": "Go 启动时校验环境与依赖配置匹配，使用专用测试数据。",
    "codeSnippet": "func runIsolated(ctx context.Context, config Config) error {\n    if err := validateEnvironment(config); err != nil {\n        return err\n    }\n    deps, err := connectIsolatedDependencies(ctx, config)\n    if err != nil {\n        return err\n    }\n    return run(ctx, deps)\n}",
    "painPoint": "测试接口连接了正式消息或通知通道，验证动作变成真实副作用。",
    "workingPrinciple": [
      "启动时核对环境与依赖配置",
      "使用隔离数据、凭据和消费组",
      "外部副作用转向受控实现"
    ],
    "tradeoffsAndPitfalls": [
      "路由标签需覆盖异步链路",
      "共享依赖需要明确读写边界"
    ],
    "relatedIds": [
      "lane",
      "dirty-request"
    ]
  },
  {
    "id": "slow-query",
    "domainId": "storage-query",
    "badge": "慢查询诊断",
    "oneLiner": "扫描、锁等待与连接排队都可能拖慢请求。",
    "plainExplanation": "缺少索引和锁竞争都可能延长查询，连接池排队还会放大请求耗时。执行计划与等待证据应结合判断。",
    "mechanicLink": "沿扫描、锁等待与连接排队追查耗时，找到拖慢情报传递的具体关卡。",
    "goPracticeTip": "Go 用 QueryContext 传递超时，同时观测连接池等待指标。",
    "codeSnippet": "func timedQuery(ctx context.Context) error {\n    queryCtx, cancel := context.WithTimeout(ctx, budget)\n    defer cancel()\n    rows, err := db.QueryContext(queryCtx, query, args...)\n    if err != nil {\n        return err\n    }\n    defer rows.Close()\n    return collect(rows)\n}",
    "painPoint": "请求大部分时间耗在数据库，实际却可能是连接池排队。",
    "workingPrinciple": [
      "沿追踪区分连接等待与执行",
      "查看执行计划和锁等待",
      "缩短扫描与事务后同负载复测"
    ],
    "tradeoffsAndPitfalls": [
      "QueryContext需驱动支持取消",
      "超时终止请求仍需核实数据库执行状态"
    ],
    "relatedIds": [
      "full-scan",
      "pessimistic-lock"
    ]
  },
  {
    "id": "cache-failures",
    "domainId": "cache-read",
    "badge": "缓存故障分类",
    "oneLiner": "穿透、击穿与雪崩可同时发生，先区分触发条件。",
    "plainExplanation": "不存在的数据回源是穿透，热键失效造成集中回源是击穿。大批失效或缓存服务故障造成广泛回源压力属于雪崩。",
    "mechanicLink": "空键反复回源是穿透、热键失效是击穿、成片失效是雪崩，各有对应的防守方法。",
    "goPracticeTip": "Go 分别测试不存在键、单热键失效与缓存全不可用，并确认回源预算。",
    "codeSnippet": "func verifyFaults(scenarios []Scenario) error {\n    for _, scenario := range scenarios {\n        result := simulateCacheFailure(scenario)\n        if result.SourceConcurrency > budget {\n        return ErrBudgetExceeded\n    }\n    }\n    return nil\n}",
    "painPoint": "把所有缓存故障都加TTL抖动，单热键和不存在键仍持续回源。",
    "workingPrinciple": [
      "识别不存在键反复查询为穿透",
      "识别单热键失效为击穿",
      "识别广泛失效或服务故障为雪崩"
    ],
    "tradeoffsAndPitfalls": [
      "三种故障可以同时发生",
      "保护策略需要一起约束源库预算"
    ],
    "relatedIds": [
      "cache-penetration",
      "cache-avalanche"
    ]
  },
  {
    "id": "replica-canary-publish",
    "badge": "正副本发布",
    "oneLiner": "编辑副本绑定审批版本，验证通过后再切换在线正本。",
    "plainExplanation": "修改独立草稿并冻结摘要。验证批准版本与内容一致。用预期在线版本条件切换并灰度观察。固定身份分组便于比较；回滚要保留可读取的旧版本。",
    "mechanicLink": "副本先试锋芒，灰度验证后接替正本，受控切换护住在线阵地。",
    "goPracticeTip": "Go 验证批准版本与内容一致，固定身份分组便于比较。",
    "codeSnippet": "func publish(ctx context.Context, draft Draft, approval Approval) error {\n    if draft.Version != approval.Version || draft.Digest != approval.Digest {\n        return ErrApprovalStale\n    }\n    if approval.State != Approved {\n        return ErrApprovalRequired\n    }\n    return repo.PublishApprovedCAS(ctx, draft, approval.ID, expectedOnlineVersion)\n}",
    "domainId": "architecture-governance",
    "painPoint": "待发布配置被并发编辑，审核通过的内容与在线版本不一致。",
    "workingPrinciple": [
      "修改独立草稿并冻结摘要",
      "验证批准版本与内容一致",
      "用预期在线版本条件切换并灰度观察"
    ],
    "tradeoffsAndPitfalls": [
      "固定身份分组便于比较",
      "回滚要保留可读取的旧版本"
    ],
    "relatedIds": [
      "dynamic-config",
      "ab-experiment-4c-4b"
    ]
  },
  {
    "id": "bc-db-isolation-cdc",
    "badge": "写读 隔离",
    "oneLiner": "按版本增量复制变更，隔离写入与查询负载。",
    "plainExplanation": "写库提交带版本变更日志。读库按版本应用更新和删除墓碑。同事务推进检查点并监控同步水位。目标库隔离提升故障边界；全量快照与增量衔接需要无缺口校验。",
    "mechanicLink": "发布变更沿日志传入在线读库，同步信标每轮点亮一格恢复进度。",
    "goPracticeTip": "Go 读库按版本应用更新和删除墓碑，目标库隔离提升故障边界。",
    "codeSnippet": "func replicate(ctx context.Context, change Change) error {\n    return target.WithTx(ctx, func(tx TargetTx) error {\n        if err := tx.ApplyPublishedIfNewer(change); err != nil {\n        return err\n    }\n        return tx.AdvanceCheckpoint(change.Partition, change.Offset)\n    })\n}",
    "domainId": "storage-query",
    "painPoint": "写入分析负载挤占在线读取，增量重放又把新值覆盖为旧值。",
    "workingPrinciple": [
      "写库提交带版本变更日志",
      "读库按版本应用更新和删除墓碑",
      "同事务推进检查点并监控同步水位"
    ],
    "tradeoffsAndPitfalls": [
      "目标库隔离提升故障边界",
      "全量快照与增量衔接需要无缺口校验"
    ],
    "relatedIds": [
      "data-heterogeneity",
      "eventual-consistency"
    ]
  },
  {
    "id": "immutable-ledger-cqrs",
    "badge": "账本投影",
    "oneLiner": "追加业务事实，用可重建的投影服务聚合查询。",
    "plainExplanation": "增量或资源变动以追加流水记录不可变业务事实，纠错通过关联原流水的冲正记录完成。CQRS 将命令写入与查询投影分开，投影按实体事件顺序更新余额或统计，并在同一事务中去重、更新结果与记录进度。投影故障后从快照和账本重放恢复；关键资产决策查询权威资产域，监控投影延迟和序号缺口。",
    "mechanicLink": "记账官入场直读投影递上情报，宕机后沿不可变账本重放恢复可用性。",
    "goPracticeTip": "Go 用事件唯一键去重，在同一事务中更新聚合值与消费记录；事件包含实体顺序时检测缺口再重放。",
    "codeSnippet": "func project(ctx context.Context, event Event) error {\n    return projection.WithTx(ctx, func(tx ProjectionTx) error {\n        fresh, err := tx.ClaimEvent(event.ID)\n        if err != nil {\n        return err\n    }\n        if !fresh {\n        return nil\n    }\n        return tx.ApplyInOrder(event)\n    })\n}",
    "domainId": "concurrency-consistency",
    "painPoint": "直接覆盖聚合值后无法追溯变动来源，投影损坏难以恢复。",
    "workingPrinciple": [
      "以追加事件记录不可变事实",
      "按实体序号幂等更新查询投影",
      "从快照和事件重放恢复读模型"
    ],
    "tradeoffsAndPitfalls": [
      "纠错追加冲正事件",
      "关键决策使用权威写模型并观测投影延迟"
    ],
    "relatedIds": [
      "idempotency",
      "cross-system-reconciliation"
    ]
  },
  {
    "id": "asset-ownership-boundary",
    "badge": "资产归属",
    "oneLiner": "业务系统记录过程，资产归属由权威资产域裁定。",
    "plainExplanation": "为数据定义唯一写入所有者。命令携带稳定键和授权范围。未知结果回到所有者按键查询确认。本地流水与远端结果分别核验；跨域接口要明确单位与状态语义。",
    "mechanicLink": "恢复可用性前先确认权威资产回执，如同援军抵达后才点亮交付信号。",
    "goPracticeTip": "Go 命令携带稳定键和授权范围，本地流水与远端结果分别核验。",
    "codeSnippet": "func confirm(ctx context.Context, requestID, ownerID string) error {\n    receipt, err := authority.GetByRequestID(ctx, requestID)\n    if err != nil { return err }\n    if receipt.OwnerID != ownerID { return ErrOwnerMismatch }\n    if receipt.State != Completed {\n        return ErrPending\n    }\n    return repo.MarkConfirmed(ctx, requestID, receipt.RecordID)\n}",
    "domainId": "concurrency-consistency",
    "painPoint": "调用方缓存状态显示成功，权威记录却尚未完成写入。",
    "workingPrinciple": [
      "为数据定义唯一写入所有者",
      "命令携带稳定键和授权范围",
      "未知结果回到所有者按键查询确认"
    ],
    "tradeoffsAndPitfalls": [
      "本地流水与远端结果分别核验",
      "跨域接口要明确单位与状态语义"
    ],
    "relatedIds": [
      "idempotency",
      "strong-consistency"
    ]
  },
  {
    "id": "cross-system-reconciliation",
    "badge": "对账回补",
    "oneLiner": "按业务键核对双边事实，差异经查证后异步修复。",
    "plainExplanation": "对账将业务流水与资产结果按业务键、类型、金额和结算窗口关联，区分延迟、缺失、重复与内容不一致。单侧缺失可能是同步延迟，超过水位和宽限期后再查权威系统。修复使用原请求键，冲正追加关联记录，任务有退避、重试上限和人工处理入口。",
    "mechanicLink": "逐项核对双边事实并幂等回补，让整条战线恢复秩序与防护。",
    "goPracticeTip": "Go 先核对稳定窗口内的双边记录，修复任务按差异键唯一入库；未知资产结果先查单，避免重复发放。",
    "codeSnippet": "func reconcile(ctx context.Context, window Window) error {\n    diff, err := reconciler.CompareStableWindow(ctx, window)\n    if err != nil {\n        return err\n    }\n    for _, item := range diff {\n        if err := jobs.EnqueueRepairOnce(ctx, item.Key, item); err != nil {\n        return err\n    }\n    }\n    return nil\n}",
    "domainId": "concurrency-consistency",
    "painPoint": "同步链路丢失一条变更，双方状态长期分叉却无人发现。",
    "workingPrinciple": [
      "按稳定水位窗口关联双边记录",
      "分类延迟、缺失和内容冲突",
      "按原操作键生成幂等修复任务"
    ],
    "tradeoffsAndPitfalls": [
      "近期差异可能只是同步延迟",
      "超出重试预算需要人工审计入口"
    ],
    "relatedIds": [
      "eventual-consistency",
      "compensation"
    ]
  },
  {
    "id": "business-spi-extension",
    "badge": "SPI 扩展",
    "oneLiner": "稳定主流程定义契约，差异策略通过扩展接口接入。",
    "plainExplanation": "用窄接口声明输入输出及错误。注册时校验实现唯一性。在子预算内调用并统一校验结果。扩展输入应固定为只读快照；扩展失败按明确协议中止或降级。",
    "mechanicLink": "统一契约为扩展策略留出接口，外挂奇兵即插即用，迅速投入战线。",
    "goPracticeTip": "Go 注册时校验实现唯一性，扩展输入应固定为只读快照。",
    "codeSnippet": "type Policy interface {\n    Evaluate(context.Context, Input) (Decision, error)\n}\nfunc apply(ctx context.Context, policy Policy, input Input) (Decision, error) {\n    callCtx, cancel := context.WithTimeout(ctx, policyBudget)\n    defer cancel()\n    decision, err := policy.Evaluate(callCtx, input)\n    if err != nil { return Decision{}, err }\n    if err := validateDecision(input, decision); err != nil { return Decision{}, err }\n    return decision, nil\n}",
    "domainId": "architecture-governance",
    "painPoint": "主流程堆满实现分支，扩展一次策略就引入额外副作用。",
    "workingPrinciple": [
      "用窄接口声明输入输出及错误",
      "注册时校验实现唯一性",
      "在子预算内调用并统一校验结果"
    ],
    "tradeoffsAndPitfalls": [
      "扩展输入应固定为只读快照",
      "扩展失败按明确协议中止或降级"
    ],
    "relatedIds": [
      "dynamic-config",
      "context"
    ]
  },
  {
    "id": "in-memory-atomic-view",
    "badge": "原子视图",
    "oneLiner": "在后台构建新快照，再原子替换读入口。",
    "plainExplanation": "后台从持久配置构建完整、独立的只读视图，校验版本后通过 atomic.Value 一次发布新快照。请求开始时 Load 一次并持有该快照，旧读者继续使用旧版本，新请求读取新版本，避免逐字段修改造成混合视图。发布后的映射、切片及引用对象保持只读，旧快照由运行时在引用释放后回收；刷新串行执行以维持版本顺序。",
    "mechanicLink": "完整新快照就绪后瞬间切换读入口，一次读取即取得清晰情报。",
    "goPracticeTip": "Go 在服务就绪前 Store 同一具体类型的初始值，串行刷新并校验版本；示例 Config 是值类型，含引用字段时做深拷贝。",
    "codeSnippet": "type Config struct { Limit int }\nvar view atomic.Value\nfunc init() { view.Store(map[string]Config{}) }\nfunc publish(rows map[string]Config) {\n    next := make(map[string]Config, len(rows))\n    for id, row := range rows { next[id] = row }\n    view.Store(next)\n}\nfunc read(id string) (Config, bool) {\n    snapshot := view.Load().(map[string]Config)\n    value, ok := snapshot[id]\n    return value, ok\n}",
    "domainId": "cache-read",
    "painPoint": "热更新逐字段改配置，读请求拿到互相冲突的新旧组合。",
    "workingPrinciple": [
      "后台构造完整独立快照",
      "校验版本后原子Store发布",
      "每个请求Load一次并保持只读"
    ],
    "tradeoffsAndPitfalls": [
      "所有Store使用同一具体类型",
      "映射与切片需复制后发布并保持只读"
    ],
    "relatedIds": [
      "dynamic-config",
      "race-condition"
    ]
  },
  {
    "id": "two-phase-freeze-settle",
    "badge": "冻结结算",
    "oneLiner": "先原子预留资产，再按唯一请求确认消耗或退回。",
    "plainExplanation": "按操作键原子预留并记录期限。确认或取消以预留态和版本为条件。同事务修改状态与资源数量。超时需要按原键查询再推进；到期释放与主动确认也会竞争。",
    "mechanicLink": "冻结令先锁住预留资源，目标处置完成后以结算凭据补充情报。",
    "goPracticeTip": "Go 确认或取消以预留态和版本为条件，超时需要按原键查询再推进。",
    "codeSnippet": "func settle(ctx context.Context, requestID string) error {\n    hold, err := assets.GetHold(ctx, requestID)\n    if err != nil {\n        return err\n    }\n    switch hold.State {\n    case Settled:\n        return nil\n    case Held:\n        return assets.SettleHeldAtomically(ctx, requestID, hold.Version)\n    default: return ErrHoldStateConflict\n    }\n}",
    "domainId": "concurrency-consistency",
    "painPoint": "并发确认与取消都成功，预留资源被重复释放或扣减。",
    "workingPrinciple": [
      "按操作键原子预留并记录期限",
      "确认或取消以预留态和版本为条件",
      "同事务修改状态与资源数量"
    ],
    "tradeoffsAndPitfalls": [
      "超时需要按原键查询再推进",
      "到期释放与主动确认也会竞争"
    ],
    "relatedIds": [
      "tcc-transaction",
      "optimistic-lock"
    ]
  },
  {
    "id": "unified-reward-fsm",
    "badge": "统一任务交付",
    "oneLiner": "状态机管理奖励生命周期，资产与展示通道分别确认。",
    "plainExplanation": "定义合法状态与事件转移表。条件更新状态并同事务写任务。消费者按任务键幂等执行并记录结果。外部调用放到事务提交后；程序重启从持久状态继续推进。",
    "mechanicLink": "发牌机在后排按状态推进交付，派出的赏金护卫站上前排接住冲击。",
    "goPracticeTip": "Go 条件更新状态并同事务写任务，外部调用放到事务提交后。",
    "codeSnippet": "func advance(ctx context.Context, id string, version int64) error {\n    return repo.WithTx(ctx, func(tx StateTx) error {\n        changed, err := tx.Transition(id, Pending, Running, version)\n        if err != nil { return err }\n        if !changed { return ErrStateConflict }\n        // 任务与状态一起提交，工作进程按任务ID幂等执行。\n        return tx.EnqueueOnce(id, ExecuteTask)\n    })\n}",
    "domainId": "concurrency-consistency",
    "painPoint": "重复消息跨过前置状态，任务执行多次且重启后无法恢复。",
    "workingPrinciple": [
      "定义合法状态与事件转移表",
      "条件更新状态并同事务写任务",
      "消费者按任务键幂等执行并记录结果"
    ],
    "tradeoffsAndPitfalls": [
      "外部调用放到事务提交后",
      "程序重启从持久状态继续推进"
    ],
    "relatedIds": [
      "idempotency",
      "saga"
    ]
  },
  {
    "id": "read-path-side-effects",
    "badge": "查询副作用",
    "oneLiner": "查询触发初始化或记账时，将写入契约和重试语义公开。",
    "plainExplanation": "将读取与命令拆为明确接口。命令先授权并携带稳定操作键。确需组合时同事务创建并返回一致结果。管理预览保持纯读取语义；HTTP方法本身无法保证实现幂等。",
    "mechanicLink": "入场动作才触发状态变化，如同命令发出后才创建业务任务。",
    "goPracticeTip": "Go 命令先授权并携带稳定操作键，管理预览保持纯读取语义。",
    "codeSnippet": "func queryOrCreate(ctx context.Context, mode Mode, actor Actor, taskID string) (Task, error) {\n    // 将读取与命令拆为明确接口。\n    // 管理预览保持纯读取语义。\n    if mode == Preview {\n        return tasks.Read(ctx, actor, taskID)\n    }\n    if err := authorizeStart(actor, taskID); err != nil { return Task{}, err }\n    return tasks.GetOrCreateOnce(ctx, actor.ID, taskID, requestID)\n}",
    "domainId": "concurrency-consistency",
    "painPoint": "浏览器预取与自动重试触发查询，查询又创建了多条记录。",
    "workingPrinciple": [
      "将读取与命令拆为明确接口",
      "命令先授权并携带稳定操作键",
      "确需组合时同事务创建并返回一致结果"
    ],
    "tradeoffsAndPitfalls": [
      "管理预览保持纯读取语义",
      "HTTP方法本身无法保证实现幂等"
    ],
    "relatedIds": [
      "http",
      "idempotency"
    ]
  },
  {
    "id": "delayed-lottery-voucher",
    "badge": "延迟异步处理",
    "oneLiner": "先持久化参与凭证，再由异步任务判奖并回写结果。",
    "plainExplanation": "事务中写唯一回执与可靠任务。工作进程按固定输入异步执行。条件写入最终结果供原回执查询。回执已接受与任务已完成分别展示；首次持久化结果供重试复用。",
    "mechanicLink": "参与凭证先落定，异步回写的结果随后化作手牌与行动余量。",
    "goPracticeTip": "Go 工作进程按固定输入异步执行，回执已接受与任务已完成分别展示。",
    "codeSnippet": "func accept(ctx context.Context, req Request) (Receipt, error) {\n    var receipt Receipt\n    err := repo.WithTx(ctx, func(tx ReceiptTx) error {\n        var err error\n        receipt, err = tx.CreateOnce(req.ID, req.Digest, req.InputVersion)\n        if err != nil { return err }\n        return tx.EnqueueOnce(receipt.ID)\n    })\n    if err != nil { return Receipt{}, err }\n    return receipt, nil\n}",
    "domainId": "architecture-governance",
    "painPoint": "同步处理耗时任务导致入口超时，客户端重试生成重复任务。",
    "workingPrinciple": [
      "事务中写唯一回执与可靠任务",
      "工作进程按固定输入异步执行",
      "条件写入最终结果供原回执查询"
    ],
    "tradeoffsAndPitfalls": [
      "回执已接受与任务已完成分别展示",
      "首次持久化结果供重试复用"
    ],
    "relatedIds": [
      "kafka",
      "unified-reward-fsm"
    ]
  },
  {
    "id": "multi-stage-fission-instance",
    "badge": "任务实例",
    "oneLiner": "任务进度绑定实例与规则版本，裂变关系按身份去重。",
    "plainExplanation": "实例固定流程规则和当前版本。事件检查前置状态与来源唯一键。同事务推进阶段并登记后续任务。规则版本升级需定义旧实例策略；阶段超时需要可恢复状态。",
    "mechanicLink": "每个任务实例守住自己的阶段进度，满足前置条件才派出下一批援军。",
    "goPracticeTip": "Go 事件检查前置状态与来源唯一键，规则版本升级需定义旧实例策略。",
    "codeSnippet": "func progress(ctx context.Context, event Event) error {\n    return repo.WithTx(ctx, func(tx WorkflowTx) error {\n        fresh, err := tx.ClaimEvent(event.ID)\n        if err != nil { return err }\n        if !fresh { return nil }\n        if err := tx.CheckPredecessors(event.InstanceID); err != nil { return err }\n        return tx.AdvanceAndEnqueue(event.InstanceID, event.ExpectedVersion)\n    })\n}",
    "domainId": "concurrency-consistency",
    "painPoint": "同一事件重复推进多个阶段，前置任务尚未完成便执行后续动作。",
    "workingPrinciple": [
      "实例固定流程规则和当前版本",
      "事件检查前置状态与来源唯一键",
      "同事务推进阶段并登记后续任务"
    ],
    "tradeoffsAndPitfalls": [
      "规则版本升级需定义旧实例策略",
      "阶段超时需要可恢复状态"
    ],
    "relatedIds": [
      "unified-reward-fsm",
      "idempotency"
    ]
  },
  {
    "id": "delivery-dag-engine",
    "badge": "请求调度 DAG",
    "oneLiner": "用有向无环图表达阶段依赖，在总预算内执行独立节点。",
    "plainExplanation": "发布时校验有向无环依赖与必需输入。就绪节点在并发预算内执行。沿总截止时间取消剩余任务并汇总结果。必需与可选节点失败策略分别声明；每次请求固定图和配置快照。",
    "mechanicLink": "召回、过滤与排序沿依赖星轨接续运行，清开敌阵后送来下一份候选情报。",
    "goPracticeTip": "Go 就绪节点在并发预算内执行，必需与可选节点失败策略分别声明。",
    "codeSnippet": "func execute(ctx context.Context, graphVersion string, input Input) (Result, error) {\n    // 发布时校验有向无环依赖与必需输入。\n    // 必需与可选节点失败策略分别声明。\n    graph, err := registry.LoadValidated(ctx, graphVersion)\n    if err != nil { return Result{}, err }\n    runCtx, cancel := context.WithTimeout(ctx, totalBudget)\n    defer cancel()\n    return executor.Run(runCtx, graph, input, maxParallel)\n}",
    "domainId": "architecture-governance",
    "painPoint": "请求聚合串行等待所有依赖，总耗时远超接口预算。",
    "workingPrinciple": [
      "发布时校验有向无环依赖与必需输入",
      "就绪节点在并发预算内执行",
      "沿总截止时间取消剩余任务并汇总结果"
    ],
    "tradeoffsAndPitfalls": [
      "必需与可选节点失败策略分别声明",
      "每次请求固定图和配置快照"
    ],
    "relatedIds": [
      "bff-aggregation-hydration",
      "concurrency-budget"
    ]
  },
  {
    "id": "recall-lazy-hydration",
    "badge": "召回补全",
    "oneLiner": "先筛选轻量候选，再为最终入选结果读取完整物料。",
    "plainExplanation": "多路读取轻量候选标识。去重过滤并排序截断。仅为入选结果批量补全且保持顺序。补全阶段再次核实权限和版本；逐项失败需要明确丢弃或终止策略。",
    "mechanicLink": "先抽取轻量候选，再补齐入选者的装备，让有限资源集中在最终阵容。",
    "goPracticeTip": "Go 去重过滤并排序截断，补全阶段再次核实权限和版本。",
    "codeSnippet": "func hydrate(ctx context.Context, query Query) ([]Item, error) {\n    ids, err := recall.Candidates(ctx, query, recallLimit)\n    if err != nil {\n        return nil, err\n    }\n    ranked := rankAndLimit(dedupe(ids), resultLimit)\n    items, err := materials.BatchVisible(ctx, query.Actor, ranked)\n    if err != nil {\n        return nil, err\n    }\n    return retainRankOrder(ranked, items), nil\n}",
    "domainId": "architecture-governance",
    "painPoint": "先补全全部候选详情，绝大部分结果随后被过滤浪费下游请求。",
    "workingPrinciple": [
      "多路读取轻量候选标识",
      "去重过滤并排序截断",
      "仅为入选结果批量补全且保持顺序"
    ],
    "tradeoffsAndPitfalls": [
      "补全阶段再次核实权限和版本",
      "逐项失败需要明确丢弃或终止策略"
    ],
    "relatedIds": [
      "bff-aggregation-hydration",
      "cache-aside"
    ]
  },
  {
    "id": "frequency-cap-fatigue",
    "badge": "频控疲劳",
    "oneLiner": "用滑动时间窗口限制频次，并根据反馈动态退避。",
    "plainExplanation": "按身份和时间窗口原子计数。依据连续失败与有效反馈调整退避。到期后重新评估并逐步恢复。滑动窗口需要限制存储成本；并发预占与释放沿用唯一凭据。",
    "mechanicLink": "重复请求确认的候选被送回冷却区，前台腾出的空间让系统喘息恢复。",
    "goPracticeTip": "Go 依据连续失败与有效反馈调整退避，滑动窗口需要限制存储成本。",
    "codeSnippet": "func permit(ctx context.Context, req Request) (Reservation, error) {\n    // 仓储以原子操作滚动窗口、去重请求并预占一次额度。\n    reservation, err := windows.Reserve(ctx, req.Subject, req.ID, time.Now())\n    if err != nil { return Reservation{}, err }\n    if !reservation.Allowed {\n        return Reservation{}, ErrRateLimited\n    }\n    return reservation, nil\n}",
    "domainId": "gateway-boundary",
    "painPoint": "单位时间内同一调用者重复请求过多，静态限额又影响正常突发。",
    "workingPrinciple": [
      "按身份和时间窗口原子计数",
      "依据连续失败与有效反馈调整退避",
      "到期后重新评估并逐步恢复"
    ],
    "tradeoffsAndPitfalls": [
      "滑动窗口需要限制存储成本",
      "并发预占与释放沿用唯一凭据"
    ],
    "relatedIds": [
      "rate-limit",
      "retry-backoff"
    ]
  },
  {
    "id": "ab-experiment-4c-4b",
    "badge": "实验分流",
    "oneLiner": "消费请求稳定入组，管理查询读取实验配置与已有结果。",
    "plainExplanation": "按实验版本与稳定身份哈希分桶。只对实际流量记录去重样本。管理预览读取配置而保持样本纯净。互斥层限制实验叠加；样本偏差和灰度安全指标需要分别检查。",
    "mechanicLink": "分流棱镜稳定选定开局的一条省力路径，同费取首张使选择可复现。",
    "goPracticeTip": "Go 只对实际流量记录去重样本，互斥层限制实验叠加。",
    "codeSnippet": "func bucket(subject, experimentVersion string, percent uint64) bool {\n    h := fnv.New64a()\n    _, _ = h.Write([]byte(experimentVersion))\n    _, _ = h.Write([]byte{0})\n    _, _ = h.Write([]byte(subject))\n    value := h.Sum64() % 10000\n    threshold := min(percent, 100) * 100\n    return value < threshold\n}",
    "domainId": "architecture-governance",
    "painPoint": "每次请求随机选版本，同一身份体验波动且样本难以比较。",
    "workingPrinciple": [
      "按实验版本与稳定身份哈希分桶",
      "只对实际流量记录去重样本",
      "管理预览读取配置而保持样本纯净"
    ],
    "tradeoffsAndPitfalls": [
      "互斥层限制实验叠加",
      "样本偏差和灰度安全指标需要分别检查"
    ],
    "relatedIds": [
      "replica-canary-publish",
      "metrics"
    ]
  },
  {
    "id": "feedback-loop-pacing",
    "badge": "反馈调权",
    "oneLiner": "去重后的行为事实驱动有界调权，预算约束独立执行。",
    "plainExplanation": "按稳定窗口去重聚合反馈。控制器计算下一窗口目标速率。限制变化幅度并按版本条件发布。观测延迟容易引发振荡；自适应速率仍受硬容量上限约束。",
    "mechanicLink": "行为反馈拨动下一周期的权重，节拍器每轮为前线节点加一分攻势。",
    "goPracticeTip": "Go 控制器计算下一窗口目标速率，观测延迟容易引发振荡。",
    "codeSnippet": "func tune(ctx context.Context, version int64, current float64) error {\n    stats, err := observations.FinalizedWindow(ctx)\n    if err != nil { return err }\n    proposed := controller.NextRate(current, stats)\n    if math.IsNaN(proposed) || math.IsInf(proposed, 0) { return ErrInvalidRate }\n    bounded := math.Max(current*0.9, math.Min(current*1.1, proposed))\n    next := math.Max(minRate, math.Min(maxRate, bounded))\n    return rates.CompareAndSwap(ctx, version, next)\n}",
    "domainId": "gateway-boundary",
    "painPoint": "负载稍有波动就大幅调速，控制参数反复震荡。",
    "workingPrinciple": [
      "按稳定窗口去重聚合反馈",
      "控制器计算下一窗口目标速率",
      "限制变化幅度并按版本条件发布"
    ],
    "tradeoffsAndPitfalls": [
      "观测延迟容易引发振荡",
      "自适应速率仍受硬容量上限约束"
    ],
    "relatedIds": [
      "rate-limit",
      "metrics"
    ]
  },
  {
    "id": "bff-aggregation-hydration",
    "badge": "BFF 聚合",
    "oneLiner": "聚合公共业务结果，再按宿主能力转换展示协议。",
    "plainExplanation": "在总预算内并行聚合已授权数据。区分必需结果和可裁剪分支。按终端协议版本编码响应。可选失败按已声明契约降级；聚合层保留领域服务的数据决策边界。",
    "mechanicLink": "聚合舱拼齐终端所需内容，开战便送出一名守护展示入口的护卫。",
    "goPracticeTip": "Go 区分必需结果和可裁剪分支，可选失败按已声明契约降级。",
    "codeSnippet": "func response(ctx context.Context, req Request) (Response, error) {\n    adapter, err := adapters.ForVersion(req.ProtocolVersion)\n    if err != nil { return Response{}, err }\n    callCtx, cancel := context.WithTimeout(ctx, aggregateBudget)\n    defer cancel()\n    model, err := aggregator.LoadAuthorized(callCtx, req.Actor, req.Query)\n    if err != nil { return Response{}, err }\n    return adapter.EncodeRequired(model)\n}",
    "domainId": "architecture-governance",
    "painPoint": "可选依赖拖慢整页，多个终端还收到大量无用字段。",
    "workingPrinciple": [
      "在总预算内并行聚合已授权数据",
      "区分必需结果和可裁剪分支",
      "按终端协议版本编码响应"
    ],
    "tradeoffsAndPitfalls": [
      "可选失败按已声明契约降级",
      "聚合层保留领域服务的数据决策边界"
    ],
    "relatedIds": [
      "delivery-dag-engine",
      "degradation"
    ]
  },
  {
    "id": "full-table-scan",
    "domainId": "storage-query",
    "badge": "扫描代价",
    "oneLiner": "执行计划逐行检查数据，扫描成本随访问量增长。",
    "plainExplanation": "缺少合适索引或过滤范围太大可能触发全表扫描，小表扫描也可能合理。需结合扫描量、返回量与执行时间判断影响。",
    "mechanicLink": "缺少合适索引就得逐行翻查，搜寻整片战场会占去大量行动时间。",
    "goPracticeTip": "Go 为大查询设置截止时间，批处理采用可恢复分页。",
    "codeSnippet": "func page(ctx context.Context, lastID int64, limit int) error {\n    queryCtx, cancel := context.WithTimeout(ctx, scanBudget)\n    defer cancel()\n    rows, err := db.QueryContext(queryCtx,\n        \"SELECT id FROM records WHERE id>? ORDER BY id LIMIT ?\", lastID, limit)\n    if err != nil { return err }\n    defer rows.Close()\n    return consumeRows(rows)\n}",
    "painPoint": "一条大查询持续扫描整表，占住连接并拖慢其他请求。",
    "workingPrinciple": [
      "查看计划与扫描返回行数",
      "判断过滤范围是否适合索引",
      "大批处理按稳定主键分段并保存进度"
    ],
    "tradeoffsAndPitfalls": [
      "小表或大范围扫描也可能合理",
      "仅增加超时无法减少扫描成本"
    ],
    "relatedIds": [
      "slow-query",
      "covering-index"
    ]
  },
{
  "id": "idl-compat",
  "domainId": "gateway-boundary",
  "campaignId": "campaign_genesis",
  "badge": "IDL 兼容演进",
  "oneLiner": "保留字段编号与可选语义，让新旧客户端平稳交接。",
  "painPoint": "字段编号被复用，旧客户端把新载荷解成错误状态。",
  "workingPrinciple": [
    "新增可选字段并保留旧字段编号",
    "保留旧读路径，对枚举未知值返回明确错误",
    "生成新旧客户端交叉测试后分批发布"
  ],
  "tradeoffsAndPitfalls": [
    "必填字段新增会破坏旧客户端",
    "删除字段后保留编号，按协议验证未知字段行为"
  ],
  "relatedIds": [
    "rpc",
    "table-driven-test"
  ],
  "plainExplanation": "新增可选字段并保留旧字段编号。保留旧读路径，对枚举未知值返回明确错误。生成新旧客户端交叉测试后分批发布。必填字段新增会破坏旧客户端。删除字段后保留编号，按协议验证未知字段行为。",
  "mechanicLink": "契约检查摘除一张危险指令，调用链路随之恢复。",
  "goPracticeTip": "必填字段新增会破坏旧客户端。片段使用标准库及项目领域接口。",
  "codeSnippet": "func decodeState(raw int32) (string, error) {\n    switch raw {\n    case 1:\n        return \"ready\", nil\n    case 2:\n        return \"done\", nil\n    default:\n        return \"\", fmt.Errorf(\"unknown state: %d\", raw)\n    }\n}"
},
{
  "id": "table-driven-test",
  "domainId": "concurrency-consistency",
  "campaignId": "campaign_genesis",
  "badge": "表驱动测试",
  "oneLiner": "用表驱动覆盖边界输入，再以竞态检测验证共享状态。",
  "painPoint": "正常用例通过，空输入和并发边界仍在上线后触发 panic。",
  "workingPrinciple": [
    "把边界输入与预期结果列成表",
    "子测试独立运行并标明用例名称",
    "并发路径使用竞态检测器覆盖共享写入"
  ],
  "tradeoffsAndPitfalls": [
    "竞态检测只覆盖实际执行的路径",
    "并行子测试隔离依赖和共享状态"
  ],
  "relatedIds": [
    "race-condition",
    "idl-compat"
  ],
  "plainExplanation": "把边界输入与预期结果列成表。子测试独立运行并标明用例名称。并发路径使用竞态检测器覆盖共享写入。竞态检测只覆盖实际执行的路径。并行子测试隔离依赖和共享状态。",
  "mechanicLink": "边界用例提前发现暗雷，为开局增加护甲。",
  "goPracticeTip": "竞态检测只覆盖实际执行的路径。片段使用标准库及项目领域接口。",
  "codeSnippet": "func TestDecode(t *testing.T) {\n    cases := []struct { name string; raw int32; wantErr bool }{\n        {\"ready\", 1, false},\n        {\"unknown\", 99, true},\n    }\n    for _, tc := range cases {\n        t.Run(tc.name, func(t *testing.T) {\n            _, err := decodeState(tc.raw)\n            if (err != nil) != tc.wantErr { t.Fatalf(\"error: %v\", err) }\n        })\n    }\n}"
},
{
  "id": "go-layered-boundary",
  "domainId": "gateway-boundary",
  "campaignId": "campaign_genesis",
  "badge": "Go 分层与错误边界",
  "oneLiner": "入口验证与领域约束分层执行，错误在有效边界归类。",
  "painPoint": "处理器吞掉数据库错误，调用方看到成功但数据没有写入。",
  "workingPrinciple": [
    "入口解析请求并确认身份权限",
    "领域层维护不变量，仓储层显式返回错误",
    "在请求边界关联请求标识并记录内部失败"
  ],
  "tradeoffsAndPitfalls": [
    "业务冲突返回稳定错误码",
    "领域接口保留取消与截止时间契约"
  ],
  "relatedIds": [
    "rpc",
    "context"
  ],
  "plainExplanation": "入口解析请求并确认身份权限。领域层维护不变量，仓储层显式返回错误。在请求边界关联请求标识并记录内部失败。业务冲突返回稳定错误码。领域接口保留取消与截止时间契约。",
  "mechanicLink": "入口与领域各守边界，升级节点便能稳步推进。",
  "goPracticeTip": "业务冲突返回稳定错误码。片段使用标准库及项目领域接口。",
  "codeSnippet": "func load(ctx context.Context, id int64) (User, error) {\n    if id <= 0 { return User{}, ErrInvalidID }\n    callCtx, cancel := context.WithTimeout(ctx, time.Second)\n    defer cancel()\n    user, err := repo.Find(callCtx, id)\n    if errors.Is(err, sql.ErrNoRows) { return User{}, ErrNotFound }\n    if err != nil {\n        return User{}, fmt.Errorf(\"find user %d: %w\", id, err)\n    }\n    return user, nil\n}"
},
{
  "id": "online-ddl-migration",
  "domainId": "storage-query",
  "campaignId": "campaign_surge",
  "badge": "在线 DDL 迁移",
  "oneLiner": "控制元数据锁等待，让结构变更与线上流量平稳共存。",
  "painPoint": "加索引等待元数据锁，后续查询排队导致接口超时。",
  "workingPrinciple": [
    "确认数据库版本、表大小和 DDL 算法能力",
    "检查长事务与元数据锁并设置短等待预算",
    "小流量执行，监控复制延迟与锁等待后逐批推广"
  ],
  "tradeoffsAndPitfalls": [
    "在线算法仍可能短暂获取元数据锁",
    "语法和等待参数按数据库版本验证"
  ],
  "relatedIds": [
    "long-tx-lock",
    "composite-index"
  ],
  "plainExplanation": "确认数据库版本、表大小和 DDL 算法能力。检查长事务与元数据锁并设置短等待预算。小流量执行，监控复制延迟与锁等待后逐批推广。在线算法仍可能短暂获取元数据锁。语法和等待参数按数据库版本验证。",
  "mechanicLink": "及时解除锁等待，下一战少受长事务拖累。",
  "goPracticeTip": "在线算法仍可能短暂获取元数据锁。片段使用标准库及项目领域接口。",
  "codeSnippet": "func addIndex(ctx context.Context, conn *sql.Conn) error {\n    _, err := conn.ExecContext(ctx, \"SET SESSION lock_wait_timeout=2\")\n    if err != nil { return err }\n    ddlCtx, cancel := context.WithTimeout(ctx, 30*time.Second)\n    defer cancel()\n    _, err = conn.ExecContext(ddlCtx,\n        \"ALTER TABLE orders ADD INDEX idx_user_time(user_id, created_at), ALGORITHM=INPLACE, LOCK=NONE\")\n    if err != nil { return fmt.Errorf(\"online index: %w\", err) }\n    return nil\n}"
},
{
  "id": "long-tx-lock",
  "domainId": "storage-query",
  "campaignId": "campaign_surge",
  "badge": "长事务与锁等待",
  "oneLiner": "缩短事务持锁时间，把慢调用移出数据库事务边界。",
  "painPoint": "事务持锁期间调用慢服务，连接池耗尽且写请求全面阻塞。",
  "workingPrinciple": [
    "按等待关系找到阻塞事务及其业务归属",
    "把远程调用移到事务外并缩小更新范围",
    "设置事务预算，在失败路径回滚并确认数据库实际结束"
  ],
  "tradeoffsAndPitfalls": [
    "客户端超时后核实服务器事务状态",
    "终止事务前确认业务副作用与回滚成本"
  ],
  "relatedIds": [
    "critical-section",
    "online-ddl-migration"
  ],
  "plainExplanation": "按等待关系找到阻塞事务及其业务归属。把远程调用移到事务外并缩小更新范围。设置事务预算，在失败路径回滚并确认数据库实际结束。客户端超时后核实服务器事务状态。终止事务前确认业务副作用与回滚成本。",
  "mechanicLink": "长事务堵住写入防线，冻结前线节点。",
  "goPracticeTip": "客户端超时后核实服务器事务状态。片段使用标准库及项目领域接口。",
  "codeSnippet": "func update(ctx context.Context, id int64) error {\n    txCtx, cancel := context.WithTimeout(ctx, time.Second)\n    defer cancel()\n    tx, err := db.BeginTx(txCtx, nil)\n    if err != nil { return err }\n    defer tx.Rollback()\n    _, err = tx.ExecContext(txCtx, \"UPDATE orders SET state=? WHERE id=?\", \"ready\", id)\n    if err != nil { return err }\n    return tx.Commit()\n}"
},
{
  "id": "golden-five-min-sop",
  "domainId": "runtime-observability",
  "campaignId": "campaign_incident",
  "badge": "黄金五分钟止血",
  "oneLiner": "按四项核心指标止血，用时间线验证服务恢复。",
  "painPoint": "零点 P99 和错误率同时上升，多人盲目改配置扩大故障。",
  "workingPrinciple": [
    "核对延迟、流量、错误率、饱和度四项信号",
    "冻结变更，指定指挥并选择回滚、限流或降级",
    "记录操作时间与恢复指标，再收集证据定位根因"
  ],
  "tradeoffsAndPitfalls": [
    "止血动作预设权限与回退条件",
    "资金与权限校验保持强约束"
  ],
  "relatedIds": [
    "metrics",
    "rollback"
  ],
  "plainExplanation": "核对延迟、流量、错误率、饱和度四项信号。冻结变更，指定指挥并选择回滚、限流或降级。记录操作时间与恢复指标，再收集证据定位根因。止血动作预设权限与回退条件。资金与权限校验保持强约束。",
  "mechanicLink": "先稳住四项核心指标，为下一场争取护甲。",
  "goPracticeTip": "止血动作预设权限与回退条件。片段使用标准库及项目领域接口。",
  "codeSnippet": "func admit(ctx context.Context, req Request) (Reply, error) {\n    if err := authorize(ctx, req); err != nil { return Reply{}, err }\n    if !limiter.Allow() { return Reply{}, ErrOverloaded }\n    callCtx, cancel := context.WithTimeout(ctx, 200*time.Millisecond)\n    defer cancel()\n    result, err := core.Handle(callCtx, req)\n    if err != nil { return Reply{}, fmt.Errorf(\"core: %w\", err) }\n    return result, nil\n}"
},
{
  "id": "shadow-load-test",
  "domainId": "architecture-governance",
  "campaignId": "campaign_incident",
  "badge": "全链路影子压测",
  "oneLiner": "隔离影子流量全链路副作用，再逐级探测容量边界。",
  "painPoint": "测试流量误写生产库，压测结果与真实容量也存在偏差。",
  "workingPrinciple": [
    "为影子请求传播可信标记并限制预算",
    "全链路路由至隔离存储、缓存与消息命名空间",
    "核对写入隔离和依赖容量后阶梯增压"
  ],
  "tradeoffsAndPitfalls": [
    "支付发信等副作用使用隔离适配器",
    "采样偏差和冷缓存会影响容量推算"
  ],
  "relatedIds": [
    "deployment",
    "lane"
  ],
  "plainExplanation": "为影子请求传播可信标记并限制预算。全链路路由至隔离存储、缓存与消息命名空间。核对写入隔离和依赖容量后阶梯增压。支付发信等副作用使用隔离适配器。采样偏差和冷缓存会影响容量推算。",
  "mechanicLink": "镜像试探节点提前承压，生产核心保留护甲。",
  "goPracticeTip": "支付发信等副作用使用隔离适配器。片段使用标准库及项目领域接口。",
  "codeSnippet": "func shadow(ctx context.Context, req Request) error {\n    if !shadowPolicy.Allowed(req) { return ErrForbidden }\n    cloned := req.Clone()\n    cloned.Namespace = \"loadtest\"\n    callCtx, cancel := context.WithTimeout(ctx, time.Second)\n    defer cancel()\n    client := isolatedClients.ForNamespace(cloned.Namespace)\n    if client == nil { return ErrMissingIsolation }\n    return client.Send(callCtx, cloned)\n}"
},
{
  "id": "pprof-flamegraph",
  "domainId": "runtime-observability",
  "campaignId": "campaign_incident",
  "badge": "pprof 火焰图定位",
  "oneLiner": "以有界采样定位热点，用相同负载验证优化收益。",
  "painPoint": "CPU 与协程数猛增，只扩容让重复编码热点继续消耗预算。",
  "workingPrinciple": [
    "限制诊断入口访问并采集有时限的 profile",
    "按累计耗时与调用栈定位热点，区分 CPU 与等待",
    "用相同负载比较修复前后耗时与分配并留存证据"
  ],
  "tradeoffsAndPitfalls": [
    "CPU 图不能直接解释所有阻塞等待",
    "采样与追踪有额外成本，按故障类型选择工具"
  ],
  "relatedIds": [
    "metrics",
    "postmortem-5why"
  ],
  "plainExplanation": "限制诊断入口访问并采集有时限的 profile。按累计耗时与调用栈定位热点，区分 CPU 与等待。用相同负载比较修复前后耗时与分配并留存证据。CPU 图不能直接解释所有阻塞等待。采样与追踪有额外成本，按故障类型选择工具。",
  "mechanicLink": "精准识别并清除热点，立即释放可用算力。",
  "goPracticeTip": "CPU 图不能直接解释所有阻塞等待。片段使用标准库及项目领域接口。",
  "codeSnippet": "func captureCPU(ctx context.Context, out io.Writer) error {\n    if err := pprof.StartCPUProfile(out); err != nil { return err }\n    defer pprof.StopCPUProfile()\n    timer := time.NewTimer(10 * time.Second)\n    defer timer.Stop()\n    select {\n    case <-ctx.Done(): return ctx.Err()\n    case <-timer.C: return nil\n    }\n}"
},
{
  "id": "postmortem-5why",
  "domainId": "runtime-observability",
  "campaignId": "campaign_incident",
  "badge": "5-Why 故障复盘",
  "oneLiner": "沿证据追问系统约束，把复盘落到可验收的改进项。",
  "painPoint": "只写操作失误，缺少发布约束的系统继续重复出事故。",
  "workingPrinciple": [
    "按指标与操作日志还原时间线",
    "逐层追问触发条件与缺失的系统约束",
    "为改进项明确负责人、期限和可重现验证"
  ],
  "tradeoffsAndPitfalls": [
    "追问以证据为依据，保留多条因果分支",
    "优先修复检测与防护能力并跟踪改进验收"
  ],
  "relatedIds": [
    "golden-five-min-sop",
    "pprof-flamegraph"
  ],
  "plainExplanation": "按指标与操作日志还原时间线。逐层追问触发条件与缺失的系统约束。为改进项明确负责人、期限和可重现验证。追问以证据为依据，保留多条因果分支。优先修复检测与防护能力并跟踪改进验收。",
  "mechanicLink": "把故障证据变成下一轮可验证的加固。",
  "goPracticeTip": "追问以证据为依据，保留多条因果分支。片段使用标准库及项目领域接口。",
  "codeSnippet": "func regression(t *testing.T) {\n    ctx, cancel := context.WithTimeout(context.Background(), time.Second)\n    defer cancel()\n    svc := newServiceWithBlockedDependency()\n    _, err := svc.Handle(ctx, validRequest())\n    if !errors.Is(err, context.DeadlineExceeded) {\n        t.Fatalf(\"expected bounded failure, got %v\", err)\n    }\n    if svc.ActiveWorkers() != 0 { t.Fatal(\"workers still active\") }\n}"
}
];

export const knowledgeEntries: Record<string, KnowledgeEntry> = Object.fromEntries(entries.map(entry => [entry.id, { ...entry, title: knowledgeIndex[entry.id].title, campaignId: entry.campaignId ?? (entry.domainId === 'cache-read' || entry.domainId === 'storage-query' ? 'campaign_surge' : entry.domainId === 'runtime-observability' || entry.domainId === 'architecture-governance' ? 'campaign_incident' : 'campaign_genesis') }]));
