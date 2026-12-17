/**
 * 后端菜单名本地化：菜单名存库只有一种语言（种子为中文，mock 为英文），
 * 对已知的系统菜单编码，若库里的名称仍是出厂默认值，就按当前语言显示 nav.menuCodes.* 的译名；
 * 管理员在「菜单管理」里改过的自定义名称保持原样。
 */
export type MenuLabelResolver = (menuCode: string, menuName: string) => string

/** admin:menu:ai.knowledgebases → ai_knowledgebases */
export function menuCodeKey(menuCode: string): string {
  return menuCode.replace(/^admin:menu:/, '').replace(/\./g, '_')
}

/** 出厂默认名（各语言译名 + 历史种子名）；命中才替换为译名。 */
const DEFAULT_MENU_NAMES: Record<string, string[]> = {
  apps: ['Agent', '业务应用', '智能体'],
  apps_sites: ['Agent', '站点管理', '智能体'],
  platform: ['Platform', '平台', 'プラットフォーム'],
  ai_modelentries: ['Model API', '模型 API', '模型入口'],
  ai_knowledgebases: ['Knowledge spaces', '知识空间', 'ナレッジスペース'],
  ai_prompttemplates: ['Prompt templates', 'Prompt 模板', 'Prompt テンプレート'],
  ai_mcpservers: ['MCP'],
  ai_skills: ['Skills', 'Skills 货架', '技能库'],
  ai_settings: ['Runtime settings', '运行设置', '実行設定'],
  stats: ['Observe', '统计', '观测', '観測'],
  ai_usage: ['AI usage', 'AI 用量', 'AI 使用量'],
  ai_harnessLab: ['Harness lab', '实验与评测', '実験と評価'],
  system: ['System', '系统管理', '系统', 'システム'],
  system_user: ['Users', '用户管理', '用户', 'ユーザー'],
  system_role: ['Roles', '角色管理', '角色', 'ロール'],
  system_menu: ['Menus', '菜单管理', '菜单', 'メニュー'],
  system_permission: ['Permissions', '权限管理', '権限'],
}

export function isDefaultMenuName(menuCode: string, menuName: string): boolean {
  const names = DEFAULT_MENU_NAMES[menuCodeKey(menuCode)]
  return names ? names.includes(menuName.trim()) : false
}

/** 由 i18n 的 t 构造解析器（nav 命名空间）。 */
export function createMenuLabelResolver(
  t: (key: string, options: { defaultValue: string }) => string,
): MenuLabelResolver {
  return (menuCode, menuName) =>
    isDefaultMenuName(menuCode, menuName)
      ? t(`menuCodes.${menuCodeKey(menuCode)}`, { defaultValue: menuName })
      : menuName
}
