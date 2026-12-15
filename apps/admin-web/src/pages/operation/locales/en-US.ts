export default {
  files: {
    title: 'File Assets',
    description: 'View media assets and upload state across agents.',
    aggregateNotice: 'Data is aggregated from per-agent REAL APIs. Upload and manage in the agent workspace.',
    aggregateFailed: 'Media failed to load for these agents; partial results are not shown: {{sites}}',
    empty: 'No cross-agent media files',
    columns: {
      site: 'Agent',
      filename: 'Filename',
      contentType: 'Type',
      fileSize: 'Size',
      status: 'Status',
      createdAt: 'Uploaded',
      actions: 'Actions',
    },
    actions: {
      manage: 'Open agent',
    },
  },
} as const
