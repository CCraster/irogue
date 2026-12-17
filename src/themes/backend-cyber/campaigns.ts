import type { ThemePack } from '../types';
export const campaigns: ThemePack['campaigns'] = {
  "campaign_genesis": {
    "name": "研发与并发筑基",
    "chapterTag": "第一章",
    "subtitle": "守住契约，驾驭并发",
    "description": "入口接入、协程退出、竞态与错误边界，沿十层分章战线完成工程实战。",
    "themeColor": "#55dfff",
    "stageFocus": "入口接入、协程退出、竞态与错误边界",
    "learningGoals": [
      "保护入口与 IDL 兼容",
      "验证协程退出和共享状态",
      "建立分层与测试约束"
    ],
    "unlockHint": "可直接出征。"
  },
  "campaign_surge": {
    "name": "存储、缓存与分布式",
    "chapterTag": "第二章",
    "subtitle": "穿越缓存与数据迷阵",
    "description": "索引、锁等待、多级缓存与一致性，沿十层分章战线完成工程实战。",
    "themeColor": "#e7b462",
    "stageFocus": "索引、锁等待、多级缓存与一致性",
    "learningGoals": [
      "识别回表与锁等待",
      "保护热点和回源预算",
      "验证分片迁移与一致性恢复"
    ],
    "unlockHint": "可直接出征。"
  },
  "campaign_incident": {
    "name": "灰度上线与 P0 救火",
    "chapterTag": "第三章",
    "subtitle": "在洪峰中守住核心",
    "description": "影子压测、灰度回滚、诊断与复盘，沿十层分章战线完成工程实战。",
    "themeColor": "#f48670",
    "stageFocus": "影子压测、灰度回滚、诊断与复盘",
    "learningGoals": [
      "隔离影子流量与副作用",
      "执行黄金五分钟止血",
      "用采样证据定位并复盘"
    ],
    "unlockHint": "可直接出征。"
  },
  "campaign_abyss": {
    "name": "全链路架构师深渊",
    "chapterTag": "第四模式",
    "subtitle": "全链路混合压测",
    "description": "全卡池、混合精英与 L0 至 L5 压测，沿十层分章战线完成工程实战。",
    "themeColor": "#a48aff",
    "stageFocus": "全卡池、混合精英与 L0 至 L5 压测",
    "learningGoals": [
      "综合调度六大架构支柱",
      "挑战混合故障与双阶段洪峰",
      "逐级验证容量与恢复策略"
    ],
    "unlockHint": "通关前三章解锁。"
  }
};
