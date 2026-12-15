export default {
  files: {
    title: 'ファイル管理',
    description: 'Agent 横断でメディア素材とアップロード状態を確認します。',
    aggregateNotice: '各 Agent REAL API から集約しています。アップロードと管理は Agent ワークスペースで行ってください。',
    aggregateFailed: '次のエージェントのメディア読み込みに失敗したため、部分結果は表示しません：{{sites}}',
    empty: '横断メディアはありません',
    columns: {
      site: 'Agent',
      filename: 'ファイル名',
      contentType: '種別',
      fileSize: 'サイズ',
      status: '状態',
      createdAt: 'アップロード日時',
      actions: '操作',
    },
    actions: {
      manage: 'エージェントを開く',
    },
  },
} as const
