type Child = Node | string | number | null | undefined | false
type Props = Record<string, unknown>

/** Tiny element builder. Text always goes in as text nodes, so player names can never inject markup. */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Props | null = null, ...kids: (Child | Child[])[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag)
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v === undefined || v === null || v === false) continue
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v as EventListener)
    else if (k === 'class') el.className = String(v)
    else if (k === 'style') el.setAttribute('style', String(v))
    else if (k in el && k !== 'list') (el as unknown as Props)[k] = v
    else el.setAttribute(k, String(v))
  }
  for (const kid of kids.flat()) if (kid !== null && kid !== undefined && kid !== false) el.append(kid instanceof Node ? kid : String(kid))
  return el
}

export const css = (n: number) => '#' + n.toString(16).padStart(6, '0')
