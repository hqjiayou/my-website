/** 打开 Cmd-K 的全局事件名（顶栏按钮等派发）。 */
export const COMMAND_MENU_OPEN_EVENT = 'v5:open-command-menu'

export function openCommandMenu() {
  window.dispatchEvent(new Event(COMMAND_MENU_OPEN_EVENT))
}
