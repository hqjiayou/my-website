export default {
  title: 'データ概要',
  description: 'よく使う管理入口です。運用集計 API はまだ未接続です。',
  notConnected: {
    title: '運用指標は未接続',
    description:
      '稼働サイト・予約・AI セッション・稼働率などの KPI には専用の集計 API が必要です。仮数字は表示しません。',
  },
  shortcuts: {
    title: 'よく使う入口',
    agents: 'エージェント一覧',
    modelEntries: 'モデル入口',
    knowledgeBases: '知識スペース',
    usage: 'AI 使用量',
    contents: 'ページコンテンツ',
    files: 'ファイル管理',
  },
  pendingNotice: 'トレンドと通知は未接続',
} as const
