import { useEffect, type RefObject } from 'react'

function label(table: HTMLTableElement) {
  const heads = [...table.querySelectorAll<HTMLElement>('thead th')].map((th) => th.textContent?.trim() ?? '')
  if (heads.length === 0) return
  table.dataset.cards = ''
  for (const row of table.tBodies[0]?.rows ?? []) {
    [...row.cells].forEach((cell, i) => {
      const text = cell.colSpan > 1 ? '' : heads[i]
      if (text) {
        if (cell.dataset.label !== text) cell.dataset.label = text
      } else delete cell.dataset.label
    })
  }
}

/**
 * Copia o cabeçalho de cada tabela para as células (data-label). O CSS usa isso para
 * mostrar cada linha como cartão no celular, sem uma segunda versão de cada tela.
 */
export function useTableCards(root: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const el = root.current
    if (!el) return
    const run = () => el.querySelectorAll('table').forEach(label)
    run()
    const observer = new MutationObserver(run)
    observer.observe(el, { childList: true, subtree: true })
    return () => observer.disconnect()
  }, [root])
}
