import type { APIRoute } from 'astro';
import { getAllProducts } from '../services/api/products';
import { getAllRecipes } from '../services/api/recipes';
import { getBlogPosts } from '../services/api/news';

const SITE = 'https://www.taqueritos.com';

const staticUrls = [
  '/es/',
  '/en/',
  '/es/nosotros/',
  '/en/about-us/',
  '/es/contacto/',
  '/en/contact/',
  '/es/productos/',
  '/en/products/',
  '/es/recetas/',
  '/en/recipes/',
  '/es/retos-torneos/',
  '/en/challenges-tournaments/',
  '/es/marcas/',
  '/en/brands/',
  '/es/blog/',
  '/en/blog/',
  '/es/participacion/',
  '/es/jurados/',
];

function normalizePath(path: string): string {
  return path.endsWith('/') ? path : `${path}/`;
}

export const GET: APIRoute = async () => {
  const [productsEs, productsEn, recipesEs, recipesEn, postsEs, postsEn] = await Promise.all([
    getAllProducts('es'),
    getAllProducts('en'),
    getAllRecipes('es'),
    getAllRecipes('en'),
    getBlogPosts('es'),
    getBlogPosts('en'),
  ]);

  const challengesModules = import.meta.glob('../locales/es/challenges/*.json', { eager: true }) as Record<string, any>;
  const challengeUrls = Object.values(challengesModules)
    .map((mod: any) => mod.default)
    .filter((challenge: any) => challenge && challenge.id)
    .map((challenge: any) => `/es/retos-torneos/${challenge.id}/`);

  const urls = [...new Set([
    ...staticUrls,
    ...productsEs.map((product) => normalizePath(`/es/productos/${product.id}`)),
    ...productsEn.map((product) => normalizePath(`/en/products/${product.id}`)),
    ...recipesEs.map((recipe) => normalizePath(`/es/recetas/${recipe.slug}`)),
    ...recipesEn.map((recipe) => normalizePath(`/en/recipes/${recipe.slug}`)),
    ...postsEs.map((post) => normalizePath(`/es/blog/${post.slug}`)),
    ...postsEn.map((post) => normalizePath(`/en/blog/${post.slug}`)),
    ...challengeUrls,
  ])];

  const body = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map((url) => `  <url><loc>${SITE}${url}</loc></url>`).join('\n')}
</urlset>`;

  return new Response(body, {
    headers: { 'Content-Type': 'application/xml; charset=utf-8' },
  });
};
