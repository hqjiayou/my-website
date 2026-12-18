import { lazy, type ComponentType, type LazyExoticComponent } from 'react'

/**
 * 将 named export 页面适配为 React.lazy（仅支持 default）。
 * 路由表继续用具名页面组件，避免整库改 default export。
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- 具名頁面 props 各異，泛型須放行
export function lazyNamed<T extends ComponentType<any>>(
  loader: () => Promise<Record<string, T>>,
  exportName: string,
): LazyExoticComponent<T> {
  return lazy(async () => {
    const mod = await loader()
    const Component = mod[exportName]
    if (!Component) {
      throw new Error(`lazyNamed: missing export "${exportName}"`)
    }
    return { default: Component }
  })
}
