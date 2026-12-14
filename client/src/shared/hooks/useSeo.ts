import { useEffect } from 'react'

const SITE = 'https://codedemons.in'
// index.html holds the home page values
const home = { title: document.title, description: document.querySelector<HTMLMetaElement>('meta[name="description"]')?.content ?? '' }

type Seo = { title?: string; description?: string; path?: string; noindex?: boolean }

function tag(selector: string, create: () => HTMLElement) {
  return document.head.querySelector(selector) ?? document.head.appendChild(create())
}

/** Keeps the <head> right while moving between pages. The first load is handled by the server (seo.util.ts). */
export function useSeo({ title = home.title, description = home.description, path = '/', noindex = false }: Seo = {}) {
  useEffect(() => {
    document.title = title
    tag('meta[name="description"]', () => Object.assign(document.createElement('meta'), { name: 'description' })).setAttribute('content', description)
    document.head.querySelector('link[rel="canonical"]')?.remove()
    document.head.querySelector('meta[name="robots"]')?.remove()
    if (noindex) document.head.append(Object.assign(document.createElement('meta'), { name: 'robots', content: 'noindex' }))
    else document.head.append(Object.assign(document.createElement('link'), { rel: 'canonical', href: SITE + path }))
  }, [title, description, path, noindex])
}
