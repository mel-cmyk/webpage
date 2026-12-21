// Gera o site estático em dist/. Uso: node build.mjs
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { layout } from './src/layout.mjs';
import { pages } from './src/pages/index.mjs';
import { SITE_URL, STAGING, url } from './src/helpers.mjs';
import { vigente } from './src/oferta.mjs';
import { paginaRedirecionamento } from './src/redirect.mjs';
import { BONUS, paginaBonus } from './src/bonus.mjs';
import { MILHAS, paginaMilhas } from './src/milhas.mjs';
import { TIKTOK, paginaTiktok } from './src/tiktok.mjs';
import { analyticsJs } from './src/analytics.mjs';
import { INTEG } from './src/integracoes.mjs';
import { siteCss, consentCss } from './src/css.mjs';

const OUT = 'dist';
const data = JSON.parse(fs.readFileSync('data/ofertas.json', 'utf8'));
data.integracoes = INTEG;
const imprensa = JSON.parse(fs.readFileSync('data/imprensa.json', 'utf8'));
data.imprensa = imprensa.materias;
data.assessoria = imprensa.assessoria;

// "A partir de" dos guias acompanha o menor preço vigente (promoção ou preço normal).
const cardGuias = data.servicos.find((x) => x.id === 'guias');
cardGuias.preco_a_partir_de = Math.min(...data.guias.map((g) => vigente(g).preco));

fs.rmSync(OUT, { recursive: true, force: true });
fs.cpSync('public', OUT, { recursive: true });
// analytics.js é montado a partir das partes em src/analytics/ (ver src/analytics.mjs)
fs.mkdirSync(path.join(OUT, 'js'), { recursive: true });
fs.writeFileSync(path.join(OUT, 'js', 'analytics.js'), analyticsJs());
// site.css e consent.css são montados a partir das partes em src/css/ (ver src/css.mjs)
fs.mkdirSync(path.join(OUT, 'css'), { recursive: true });
fs.writeFileSync(path.join(OUT, 'css', 'site.css'), siteCss());
fs.writeFileSync(path.join(OUT, 'css', 'consent.css'), consentCss());

const all = pages(data);
for (const p of all) {
  const html = layout({ data, ...p });
  const file = path.join(OUT, p.path, 'index.html');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, html);
}

// Páginas de venda dos guias (React), montadas por lps/build.mjs. Precisa de: npm ci --prefix lps
const lpsPaginas = data.guias.map((g) => ({ path: g.landing, title: g.nome }));
if (process.env.SKIP_LPS !== '1') {
  if (!fs.existsSync('lps/node_modules')) throw new Error('Falta instalar as páginas dos guias: rode "npm ci --prefix lps" (ou use SKIP_LPS=1 para pular).');
  execFileSync('node', ['lps/build.mjs'], { stdio: 'inherit' });
}

// Página única de entrega dos bônus (data/bonus-criancas.json): fora de pages() de propósito, para não entrar no sitemap nem no llms.txt.
{
  for (const b of BONUS.bonus) {
    const pdf = path.join('public/bonus', b.arquivo);
    if (fs.existsSync(pdf)) continue;
    const aviso = `O PDF do bônus "${b.id}" não está em ${pdf}. O botão de download ficaria quebrado.`;
    if (process.env.CI) throw new Error(aviso);
    console.warn(`AVISO: ${aviso}`);
  }
  const b = paginaBonus(data);
  const file = path.join(OUT, b.path, 'index.html');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, layout({ data, ...b }));
}

// Página não listada da referência do milheiro (data/referencia-milhas.json): fora de pages() de propósito, como a dos bônus.
{
  const planilha = path.join('public', MILHAS.pagina.planilha);
  if (!fs.existsSync(planilha)) throw new Error(`A planilha da calculadora de milhas não está em ${planilha}.`);
  const m = paginaMilhas(data);
  const file = path.join(OUT, m.path, 'index.html');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, layout({ data, ...m }));
}

// Página de entrada do TikTok (data/tiktok.json): fora de pages() de propósito, como a dos bônus.
{
  const pdf = path.join('public', TIKTOK.checklist.arquivo);
  if (!fs.existsSync(pdf)) throw new Error(`O checklist do TikTok não está em ${pdf}.`);
  const t = paginaTiktok(data);
  const file = path.join(OUT, t.path, 'index.html');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, layout({ data, ...t }));
}

// 404
fs.writeFileSync(
  path.join(OUT, '404.html'),
  layout({
    data,
    path: '/404/',
    title: 'Página não encontrada | Mel Rolan',
    description: 'Página não encontrada.',
    body: `<section class="hero"><div class="wrap narrow center"><h1>Página não encontrada</h1><p class="lead">O endereço pode ter mudado.</p><a class="btn" href="${url('/')}">Voltar para o início</a></div></section>`,
  })
);

// Redirecionamentos dos endereços antigos (Wix).
// GitHub Pages não faz redirecionamento 301 no servidor: geramos uma página com meta refresh imediato,
// que o Google trata como redirecionamento permanente. Na Netlify, o arquivo _redirects faz o 301 de verdade.
const { redirecionamentos } = JSON.parse(fs.readFileSync('data/redirects.json', 'utf8'));
const destino = (to) => (/^https?:/.test(to) ? to : url(to));
const netlify = [];
for (const [from, to] of Object.entries(redirecionamentos)) {
  const alvo = destino(to);
  const canon = /^https?:/.test(to) ? to : `${SITE_URL}${to}`;
  const file = path.join(OUT, from, 'index.html');
  if (!fs.existsSync(file)) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, paginaRedirecionamento(alvo, canon));
  }
  netlify.push(`${encodeURI(from)}  ${encodeURI(to)}  301`);
}
fs.writeFileSync(path.join(OUT, '_redirects'), netlify.join('\n') + '\n');

// sitemap.xml
// Sem <lastmod>: a data do build mudava em todas as páginas a cada publicação, e o Google passa a ignorar
// lastmod que não reflete mudança real de conteúdo.
fs.writeFileSync(
  path.join(OUT, 'sitemap.xml'),
  `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${[...all, ...lpsPaginas]
    .map((p) => `  <url><loc>${SITE_URL}${p.path}</loc></url>`)
    .join('\n')}\n</urlset>\n`
);

// robots.txt (o endereço de teste não é indexado)
fs.writeFileSync(
  path.join(OUT, 'robots.txt'),
  STAGING
    ? 'User-agent: *\nDisallow: /\n'
    : `User-agent: *\nAllow: /\nDisallow: /bonus/\nDisallow: /referencia-milhas/\nDisallow: /tiktok/\nDisallow: /checklist/\n\nSitemap: ${SITE_URL}/sitemap.xml\n`
);

// llms.txt (resumo do site para assistentes de IA; o Google não usa, outras IAs podem usar)
const m = data.marca;
const TRIP_URL_LLMS = JSON.parse(fs.readFileSync('data/conteudo.json', 'utf8')).tripadvisor.url;
fs.writeFileSync(
  path.join(OUT, 'llms.txt'),
  `# Mel Rolan Travel Designer\n\n> Tours privativos em português em Paris, roteiros sob medida, consultoria de viagem e guias digitais para brasileiros. Mel Rolan é brasileira, vive em Paris há mais de ${m.anos_na_franca.replace('+', '')} anos e já atendeu mais de ${m.familias_atendidas.replace('+', '')} famílias em todos os serviços. Nota ${m.nota_satisfacao} de 10 em ${m.pesquisas_satisfacao} pesquisas de satisfação (${m.periodo_pesquisas}).\n\n## Páginas\n${[
    ...all,
    ...lpsPaginas,
  ]
    .filter((p) => p.path !== '/404/')
    .map((p) => `- [${p.title.split(' | ')[0]}](${SITE_URL}${p.path})${p.description ? `: ${p.description}` : ''}`)
    .join(
      '\n'
    )}\n\n## Fatos\n- Empresa: Mel Rolan Travel Designer, fundada em ${m.ano_fundacao}, com sede em Paris (SIRET ${m.siret_franca}) e CNPJ ${m.cnpj_brasil} no Brasil.\n- Fundadora: Mel Rolan, brasileira, bacharel em Turismo, vive na França há mais de ${m.anos_na_franca.replace('+', '')} anos. Atende em português.\n- Público: viajantes brasileiros, em especial famílias com crianças, casais e mulheres que viajam sozinhas.\n- Tours: privativos, a pé, em português, de 3 h a 8 h, com preço por grupo em euros (valores atualizados em cada página de tour).\n- Avaliações: Tripadvisor (${TRIP_URL_LLMS}).\n\n## Contato\n- WhatsApp: ${m.whatsapp_site}\n- E-mail: ${m.email}\n- Instagram: ${m.instagram}\n`
);

console.log(`OK: ${all.length} páginas geradas em ${OUT}/ (+ ${lpsPaginas.length} páginas de guias)`);
