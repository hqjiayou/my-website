export default {
  title: 'Overview',
  description: 'Common admin entry points; ops aggregation APIs are not connected yet.',
  notConnected: {
    title: 'Ops metrics not connected',
    description:
      'KPIs such as active sites, reservations, AI sessions, and uptime need a dedicated aggregation API. Placeholder numbers are not shown.',
  },
  shortcuts: {
    title: 'Shortcuts',
    agents: 'Agents',
    modelEntries: 'Model entries',
    knowledgeBases: 'Knowledge bases',
    usage: 'AI usage',
    contents: 'Contents',
    files: 'Files',
  },
  pendingNotice: 'Trends and reminders are not wired yet',
} as const
