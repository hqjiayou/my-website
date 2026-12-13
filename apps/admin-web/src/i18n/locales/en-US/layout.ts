export default {
  sidebar: {
    kicker: 'Console',
    title: 'Agent Console',
    emptyMenus: 'No menus available',
  },
  header: {
    subtitle: 'Agent Console',
    logout: 'Sign out',
    anonymous: 'Admin',
  },
  search: {
    placeholder: 'Search modules…',
  },
  language: {
    label: 'Language',
    'zh-CN': '中文',
    'en-US': 'English',
    'ja-JP': '日本語',
  },
  fallbackPageTitle: 'Workspace',
  emptyModule: {
    initLead: 'Suggested next steps to ship this module:',
  },
  userMenu: {
    appearance: 'Appearance',
    logout: 'Sign out',
    logoutConfirm: 'Are you sure you want to sign out?',
  },
  dialog: {
    cancel: 'Cancel',
  },
  preferences: {
    title: 'Appearance & preferences',
    description: 'Customize theme, font size, density, and other local UI settings.',
    close: 'Close settings panel',
    themeMode: {
      label: 'Theme',
      light: 'Light',
      dark: 'Dark',
      system: 'System',
    },
    fontSize: {
      label: 'Font size',
      small: 'Small',
      medium: 'Medium',
      large: 'Large',
    },
    pageDensity: {
      label: 'Density',
      comfortable: 'Comfortable',
      default: 'Default',
      compact: 'Compact',
    },
    primaryColor: {
      label: 'Accent color',
      blue: 'Blue',
      purple: 'Purple',
      green: 'Green',
      orange: 'Orange',
      studioNote:
        'Agent Studio uses a neutral ink accent in light mode, so this option has no effect there. It still applies in dark mode and on other pages.',
    },
    sidebar: {
      label: 'Sidebar',
      collapsed: 'Collapse sidebar',
      expandAction: 'Expand sidebar',
      collapseAction: 'Collapse sidebar',
    },
    clearLocal: 'Reset local settings',
    clearHint: 'Clears UI preferences only. Sign-in and tokens are not affected.',
    clearConfirm: 'Reset all local UI settings to defaults?',
  },
} as const
