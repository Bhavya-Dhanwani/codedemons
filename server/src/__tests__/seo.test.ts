import { readFileSync } from 'node:fs';
import { renderSeo, seoFor, sitemap } from '../shared/utils/seo.util';

// the real page, so a renamed tag in index.html fails here
const html = readFileSync('../client/index.html', 'utf8');
const find = async (slug: string) => (slug === 'orbit' ? { slug, name: 'Orbit "A&B"', intro: 'x', cover: '/work/orbit-1.webp' } : null);

describe('seo', () => {
  it('gives a project its own tags, escaped', async () => {
    const out = renderSeo(html, await seoFor('/work/orbit/', find));
    expect(out).toContain('<title>Orbit &quot;A&amp;B&quot; | codedemons</title>');
    expect(out).toContain('rel="canonical" href="https://codedemons.in/work/orbit"');
    expect(out).toContain('property="og:image" content="https://codedemons.in/work/orbit-1.webp"');
    expect(out).not.toContain('og:image:width');
  });

  it('404s unknown pages and hides private ones', async () => {
    expect((await seoFor('/work/nope', find)).status).toBe(404);
    expect((await seoFor('/nope', find)).status).toBe(404);
    const portal = await seoFor('/portal/login', find);
    expect(portal.status).toBeUndefined();
    expect(renderSeo(html, portal)).toContain('content="noindex"');
  });

  it('lists projects in the sitemap', () => {
    expect(sitemap([{ slug: 'orbit' }])).toContain('<loc>https://codedemons.in/work/orbit</loc>');
  });
});
