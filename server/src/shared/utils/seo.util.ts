// Per-page <head> for the built SPA. Link-preview crawlers (WhatsApp, LinkedIn, X) never run JavaScript,
// so the server has to put the right tags into index.html before sending it.
// Keep the titles in step with client/src/shared/hooks/useSeo.ts callers.

export const SITE_URL = "https://codedemons.in";

export type SeoProject = { slug: string; name: string; kind?: string; intro?: string; cover?: string; updatedAt?: Date };

export type PageSeo = { status?: number; title?: string; description?: string; path?: string; image?: string; noindex?: boolean };

const escape = (v: string) => v.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const clip = (v: string, max = 160) => (v.length <= max ? v : `${v.slice(0, max - 1).replace(/\s+\S*$/, "")}…`);
export const absolute = (url: string) => new URL(url, SITE_URL).href;

const NOT_FOUND: PageSeo = { status: 404, title: "Page not found | codedemons", noindex: true };

/** What this URL should say about itself. `find` looks up one published project. */
export async function seoFor(pathname: string, find: (slug: string) => Promise<SeoProject | null>): Promise<PageSeo> {
    const path = pathname.replace(/\/+$/, "") || "/";

    // the home page tags are already in index.html
    if (path === "/") return {};
    if (path === "/work") {
        return {
            path,
            title: "Our Work: Websites, Web Apps & 3D Projects | codedemons",
            description: "Case studies from codedemons: websites, web apps and 3D experiences we designed and built.",
        };
    }
    // private app screens: reachable, never indexed
    if (/^\/(admin|portal|login|signup)(\/|$)/.test(path)) return { noindex: true };

    const slug = /^\/work\/([^/]+)$/.exec(path)?.[1];
    if (!slug) return NOT_FOUND;
    const project = await find(slug);
    if (!project) return NOT_FOUND;
    return {
        path,
        title: `${project.name}${project.kind ? `: ${project.kind}` : ""} | codedemons`,
        description: clip(project.intro || `${project.name}, a project designed and built by codedemons.`),
        image: project.cover ? absolute(project.cover) : undefined,
    };
}

/** Rewrites the tags index.html already has. */
export function renderSeo(html: string, seo: PageSeo): string {
    const set = (key: string, value: string) => {
        html = html.replace(new RegExp(`(<meta (?:name|property)="${key}" content=")[^"]*`), (_, start) => start + escape(value));
    };

    if (seo.title) {
        html = html.replace(/<title>[^<]*<\/title>/, () => `<title>${escape(seo.title!)}</title>`);
        set("og:title", seo.title);
        set("twitter:title", seo.title);
    }
    if (seo.description) {
        set("description", seo.description);
        set("og:description", seo.description);
        set("twitter:description", seo.description);
    }
    if (seo.path) {
        const url = absolute(seo.path);
        html = html.replace(/(<link rel="canonical" href=")[^"]*/, (_, start) => start + escape(url));
        set("og:url", url);
    }
    if (seo.image) {
        set("og:image", seo.image);
        set("twitter:image", seo.image);
        set("og:image:alt", seo.title ?? "codedemons");
        // the size tags describe the default card only
        html = html.replace(/\s*<meta property="og:image:(width|height)"[^>]*>/g, "");
    }
    if (seo.noindex) {
        html = html.replace(/\s*<link rel="canonical"[^>]*>/, "").replace("</head>", `<meta name="robots" content="noindex" />\n  </head>`);
    }
    return html;
}

export function sitemap(projects: Pick<SeoProject, "slug" | "updatedAt">[]): string {
    const urls = [
        { path: "/" },
        { path: "/work" },
        ...projects.map((p) => ({ path: `/work/${encodeURIComponent(p.slug)}`, updatedAt: p.updatedAt })),
    ] as { path: string; updatedAt?: Date }[];

    const body = urls.map((u) => `  <url><loc>${escape(absolute(u.path))}</loc>${u.updatedAt ? `<lastmod>${u.updatedAt.toISOString().slice(0, 10)}</lastmod>` : ""}</url>`).join("\n");
    return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${body}\n</urlset>\n`;
}
