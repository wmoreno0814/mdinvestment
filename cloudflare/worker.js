// Worker de Cloudflare: noticias de mercados en español para mdinvestment.net
// Ruta: mdinvestment.net/api/noticias*
// Lee los feeds RSS cuando alguien visita la web y guarda el resultado 5 minutos.
// Si un medio no responde, usa sus noticias de la copia que genera GitHub Actions.
// Solo publica titular, resumen breve, fuente y enlace. No necesita claves.
// Las fuentes y los tickers son los mismos que en scripts/noticias.py: cambia ambos a la vez.

const COPIA = 'https://raw.githubusercontent.com/wmoreno0814/mdinvestment/datos/news.json';
const investing = n => `https://es.investing.com/rss/news_${n}.rss`;
const FEEDS = [
  { url: investing(25), fuente: 'Investing.com', categoria: 'Acciones' },
  { url: investing(14), fuente: 'Investing.com', categoria: 'Economía' },
  { url: investing(11), fuente: 'Investing.com', categoria: 'Materias primas' },
  { url: investing(1), fuente: 'Investing.com', categoria: 'Divisas' },
  { url: 'https://feeds.elpais.com/mrss-s/pages/ep/site/cincodias.elpais.com/section/mercados-financieros/portada', fuente: 'Cinco Días', categoria: 'Mercados' },
  { url: 'https://www.bloomberglinea.com/arc/outboundfeeds/rss/?outputType=xml', fuente: 'Bloomberg Línea' }, // categoría según el enlace
];
const SECCIONES = { mercados: 'Mercados', economia: 'Economía', negocios: 'Acciones', latinoamerica: 'LatAm' };
const MAX_POR_CATEGORIA = 15;
const MAX_MS = 96 * 3600e3;
const CACHE_SEGUNDOS = 300;

const TICKERS = [
  { patron: /(?<![\p{L}\d_])(?:Nvidia)(?![\p{L}\d_])/u, simbolo: 'NASDAQ:NVDA' },
  { patron: /(?<![\p{L}\d_])(?:Apple)(?![\p{L}\d_])/u, simbolo: 'NASDAQ:AAPL' },
  { patron: /(?<![\p{L}\d_])(?:Microsoft)(?![\p{L}\d_])/u, simbolo: 'NASDAQ:MSFT' },
  { patron: /(?<![\p{L}\d_])(?:Amazon)(?![\p{L}\d_])/u, simbolo: 'NASDAQ:AMZN' },
  { patron: /(?<![\p{L}\d_])(?:Alphabet|Google)(?![\p{L}\d_])/u, simbolo: 'NASDAQ:GOOGL' },
  { patron: /(?<![\p{L}\d_])(?:Meta Platforms)(?![\p{L}\d_])/u, simbolo: 'NASDAQ:META' },
  { patron: /(?<![\p{L}\d_])(?:Tesla)(?![\p{L}\d_])/u, simbolo: 'NASDAQ:TSLA' },
  { patron: /(?<![\p{L}\d_])(?:Netflix)(?![\p{L}\d_])/u, simbolo: 'NASDAQ:NFLX' },
  { patron: /(?<![\p{L}\d_])(?:Broadcom)(?![\p{L}\d_])/u, simbolo: 'NASDAQ:AVGO' },
  { patron: /(?<![\p{L}\d_])(?:AMD)(?![\p{L}\d_])/u, simbolo: 'NASDAQ:AMD' },
  { patron: /(?<![\p{L}\d_])(?:Intel)(?![\p{L}\d_])/u, simbolo: 'NASDAQ:INTC' },
  { patron: /(?<![\p{L}\d_])(?:Micron)(?![\p{L}\d_])/u, simbolo: 'NASDAQ:MU' },
  { patron: /(?<![\p{L}\d_])(?:Palantir)(?![\p{L}\d_])/u, simbolo: 'NASDAQ:PLTR' },
  { patron: /(?<![\p{L}\d_])(?:Oracle)(?![\p{L}\d_])/u, simbolo: 'NYSE:ORCL' },
  { patron: /(?<![\p{L}\d_])(?:JPMorgan|JP Morgan)(?![\p{L}\d_])/u, simbolo: 'NYSE:JPM' },
  { patron: /(?<![\p{L}\d_])(?:Boeing)(?![\p{L}\d_])/u, simbolo: 'NYSE:BA' },
  { patron: /(?<![\p{L}\d_])(?:Pfizer)(?![\p{L}\d_])/u, simbolo: 'NYSE:PFE' },
  { patron: /(?<![\p{L}\d_])(?:Zoetis)(?![\p{L}\d_])/u, simbolo: 'NYSE:ZTS' },
  { patron: /(?<![\p{L}\d_])(?:Exxon\p{L}*)(?![\p{L}\d_])/u, simbolo: 'NYSE:XOM' },
  { patron: /(?<![\p{L}\d_])(?:Chevron)(?![\p{L}\d_])/u, simbolo: 'NYSE:CVX' },
  { patron: /(?<![\p{L}\d_])(?:Walmart)(?![\p{L}\d_])/u, simbolo: 'NASDAQ:WMT' },
  { patron: /(?<![\p{L}\d_])(?:Coca-Cola)(?![\p{L}\d_])/u, simbolo: 'NYSE:KO' },
  { patron: /(?<![\p{L}\d_])(?:Disney)(?![\p{L}\d_])/u, simbolo: 'NYSE:DIS' },
  { patron: /(?<![\p{L}\d_])(?:Ford)(?![\p{L}\d_])/u, simbolo: 'NYSE:F' },
  { patron: /(?<![\p{L}\d_])(?:Berkshire)(?![\p{L}\d_])/u, simbolo: 'NYSE:BRK.B' },
  { patron: /(?<![\p{L}\d_])(?:Mercado ?Libre)(?![\p{L}\d_])/u, simbolo: 'NASDAQ:MELI' },
  { patron: /(?<![\p{L}\d_])(?:EUR\/USD)(?![\p{L}\d_])/u, simbolo: 'FX:EURUSD' },
  { patron: /(?<![\p{L}\d_])(?:[Oo]ro)(?![\p{L}\d_])/u, simbolo: 'OANDA:XAUUSD' },
];

const ENTIDADES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const decodificar = t => t.replace(/&(#x[\da-f]+|#\d+|[a-z]+);/gi, (todo, e) => {
  if (e[0] !== '#') return ENTIDADES[e.toLowerCase()] ?? todo;
  const n = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
  return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : '';
});

function limpiar(texto, maximo = 220) {
  const t = decodificar(decodificar(texto).replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
  return t.length > maximo ? t.slice(0, maximo).replace(/\s\S*$/, '').replace(/[ ,;:.]+$/, '') + '…' : t;
}

// Busca con indexOf, sin recorrer el artículo completo que incluyen algunos feeds.
function campo(item, nombre) {
  const abre = item.indexOf(`<${nombre}>`);
  if (abre < 0) return '';
  const inicio = abre + nombre.length + 2;
  const fin = item.indexOf(`</${nombre}>`, inicio);
  if (fin < 0) return '';
  return item.slice(inicio, fin).trim().replace(/^<!\[CDATA\[([\s\S]*)\]\]>$/, '$1');
}

// Investing.com publica la hora en UTC sin indicarlo.
const fechaMs = t => Date.parse(/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(t) ? t.replace(' ', 'T') + 'Z' : t);

async function leerFeed({ url, fuente, categoria }) {
  const r = await fetch(url, {
    headers: { 'User-Agent': 'Mozilla/5.0 (compatible; RSS reader)' },
    signal: AbortSignal.timeout(8000),
  });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const noticias = [];
  for (const item of (await r.text()).split(/<item[ >]/).slice(1)) {
    const enlace = decodificar(campo(item, 'link'));
    const grupo = categoria || SECCIONES[enlace.split('/')[3]];
    const ms = fechaMs(campo(item, 'pubDate'));
    const titulo = limpiar(campo(item, 'title'));
    if (!titulo || !grupo || !enlace.startsWith('https://') || Number.isNaN(ms)) continue;
    const resumen = limpiar(campo(item, 'description'));
    const texto = `${titulo} ${resumen}`;
    noticias.push({
      titulo, resumen, url: enlace, fuente, categoria: grupo,
      fecha: new Date(ms).toISOString(),
      tickers: TICKERS.filter(t => t.patron.test(texto)).slice(0, 3).map(t => t.simbolo),
    });
  }
  if (!noticias.length) throw new Error('sin noticias');
  return noticias;
}

async function reunir() {
  const ahora = Date.now();
  const resultados = await Promise.allSettled(FEEDS.map(leerFeed));
  let actualizado = new Date(ahora).toISOString();
  let todas = resultados.flatMap(r => (r.status === 'fulfilled' ? r.value : []));

  const caidos = FEEDS.filter((_, i) => resultados[i].status === 'rejected');
  if (caidos.length) {
    try {
      const copia = await (await fetch(COPIA, { signal: AbortSignal.timeout(5000) })).json();
      todas = todas.concat(copia.noticias.filter(n =>
        caidos.some(f => f.fuente === n.fuente && (!f.categoria || f.categoria === n.categoria))));
      actualizado = copia.actualizado; // la web muestra la antigüedad de la parte menos reciente
    } catch { /* se sirven las fuentes que sí respondieron */ }
  }

  const vistas = new Set(), cuenta = {};
  const noticias = todas
    .sort((a, b) => Date.parse(b.fecha) - Date.parse(a.fecha))
    .filter(n => {
      const ms = Date.parse(n.fecha), titulo = n.titulo.toLowerCase();
      if (vistas.has(n.url) || vistas.has(titulo) || ms > ahora + 9e5 || ahora - ms > MAX_MS) return false;
      if ((cuenta[n.categoria] ?? 0) >= MAX_POR_CATEGORIA) return false;
      vistas.add(n.url).add(titulo);
      cuenta[n.categoria] = (cuenta[n.categoria] ?? 0) + 1;
      return true;
    });

  return {
    actualizado,
    // Para revisar de un vistazo si algún medio bloquea a Cloudflare.
    fuentes: FEEDS.map((f, i) => ({
      fuente: f.fuente, categoria: f.categoria ?? 'por sección',
      estado: resultados[i].status === 'fulfilled' ? 'ok' : String(resultados[i].reason?.message ?? 'error'),
    })),
    noticias,
  };
}

export default {
  async fetch(request, env, ctx) {
    if (request.method !== 'GET') return new Response('Método no permitido', { status: 405, headers: { Allow: 'GET' } });
    // Clave fija: añadir ?x=1 a la dirección no se salta la caché.
    const clave = new Request(new URL('/api/noticias', request.url));
    const guardada = await caches.default.match(clave);
    if (guardada) return guardada;

    const datos = await reunir();
    if (!datos.noticias.length) {
      return Response.json({ error: 'Ninguna fuente respondió', fuentes: datos.fuentes }, { status: 502, headers: { 'Cache-Control': 'no-store' } });
    }
    const respuesta = Response.json(datos, { headers: { 'Cache-Control': `public, max-age=${CACHE_SEGUNDOS}` } });
    ctx.waitUntil(caches.default.put(clave, respuesta.clone()));
    return respuesta;
  },
};
