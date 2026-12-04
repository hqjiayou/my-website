export default {
  title: '数据概览',
  description: '常用管理入口；运营聚合指标尚未接入。',
  notConnected: {
    title: '运营指标尚未接入',
    description: '活跃站点、预约、AI 会话与可用率等 KPI 需要独立聚合 API；当前不展示占位数字。',
  },
  shortcuts: {
    title: '常用入口',
    agents: '智能体列表',
    modelEntries: '模型入口',
    knowledgeBases: '知识空间',
    usage: 'AI 用量',
    contents: '页面内容',
    files: '文件管理',
  },
  pendingNotice: '趋势与提醒待接入',
} as const
