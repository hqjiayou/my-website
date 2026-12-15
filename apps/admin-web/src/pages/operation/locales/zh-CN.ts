export default {
  files: {
    title: '文件管理',
    description: '跨 Agent 查看媒体素材与上传状态。',
    aggregateNotice: '数据来自各 Agent REAL API 聚合；上传与管理请进入对应 Agent 工作台。',
    aggregateFailed: '以下智能体的媒体加载失败，未展示部分结果：{{sites}}',
    empty: '暂无跨 Agent 媒体文件',
    columns: {
      site: 'Agent',
      filename: '文件名',
      contentType: '类型',
      fileSize: '大小',
      status: '状态',
      createdAt: '上传时间',
      actions: '操作',
    },
    actions: {
      manage: '打开智能体',
    },
  },
} as const
