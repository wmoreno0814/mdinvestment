"""Genera news.json con titulares de mercados en español (feeds RSS públicos).

Uso: python scripts/noticias.py SALIDA [ANTERIOR]
Solo guarda titular, resumen breve, fuente y enlace: nunca el artículo completo.
No necesita claves ni librerías externas.
"""
import html
import json
import re
import sys
import urllib.request
import xml.etree.ElementTree as ET
from datetime import datetime, timedelta, timezone
from email.utils import parsedate_to_datetime
from pathlib import Path

INVESTING = "https://es.investing.com/rss/news_{}.rss"
# (url, fuente, categoría). Categoría None = se deduce del enlace.
FEEDS = [
    (INVESTING.format(25), "Investing.com", "Acciones"),
    (INVESTING.format(14), "Investing.com", "Economía"),
    (INVESTING.format(11), "Investing.com", "Materias primas"),
    (INVESTING.format(1), "Investing.com", "Divisas"),
    ("https://feeds.elpais.com/mrss-s/pages/ep/site/cincodias.elpais.com/section/mercados-financieros/portada",
     "Cinco Días", "Mercados"),
    ("https://www.bloomberglinea.com/arc/outboundfeeds/rss/?outputType=xml", "Bloomberg Línea", None),
]
SECCIONES = {"mercados": "Mercados", "economia": "Economía", "negocios": "Acciones", "latinoamerica": "LatAm"}
MAX_POR_CATEGORIA = 15
MAX_HORAS = 96

# Texto que aparece en la noticia -> símbolo de TradingView.
TICKERS = [
    (r"Nvidia", "NASDAQ:NVDA"), (r"Apple", "NASDAQ:AAPL"), (r"Microsoft", "NASDAQ:MSFT"),
    (r"Amazon", "NASDAQ:AMZN"), (r"Alphabet|Google", "NASDAQ:GOOGL"), (r"Meta Platforms", "NASDAQ:META"),
    (r"Tesla", "NASDAQ:TSLA"), (r"Netflix", "NASDAQ:NFLX"), (r"Broadcom", "NASDAQ:AVGO"), (r"AMD", "NASDAQ:AMD"),
    (r"Intel", "NASDAQ:INTC"), (r"Micron", "NASDAQ:MU"), (r"Palantir", "NASDAQ:PLTR"), (r"Oracle", "NYSE:ORCL"),
    (r"JPMorgan|JP Morgan", "NYSE:JPM"), (r"Boeing", "NYSE:BA"), (r"Pfizer", "NYSE:PFE"), (r"Zoetis", "NYSE:ZTS"),
    (r"Exxon\w*", "NYSE:XOM"), (r"Chevron", "NYSE:CVX"), (r"Walmart", "NASDAQ:WMT"), (r"Coca-Cola", "NYSE:KO"),
    (r"Disney", "NYSE:DIS"), (r"Ford", "NYSE:F"), (r"Berkshire", "NYSE:BRK.B"), (r"Mercado ?Libre", "NASDAQ:MELI"),
    (r"EUR/USD", "FX:EURUSD"), (r"[Oo]ro", "OANDA:XAUUSD"),
]


def limpiar(texto, maximo):
    texto = html.unescape(re.sub(r"<[^>]+>", " ", html.unescape(texto or "")))
    texto = re.sub(r"\s+", " ", texto).strip()
    if len(texto) > maximo:
        texto = texto[:maximo].rsplit(" ", 1)[0].rstrip(" ,;:.") + "…"
    return texto


def fecha_utc(texto):
    texto = (texto or "").strip()
    try:
        fecha = datetime.fromisoformat(texto)
    except ValueError:
        fecha = parsedate_to_datetime(texto)
    # Investing.com publica la hora en UTC sin indicarlo.
    return (fecha if fecha.tzinfo else fecha.replace(tzinfo=timezone.utc)).astimezone(timezone.utc)


def leer_feed(url, fuente, categoria):
    peticion = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 (compatible; RSS reader)"})
    with urllib.request.urlopen(peticion, timeout=30) as respuesta:
        raiz = ET.fromstring(respuesta.read())
    noticias = []
    for item in raiz.iter("item"):
        try:
            enlace = (item.findtext("link") or "").strip()
            titulo = limpiar(item.findtext("title"), 220)
            fecha = fecha_utc(item.findtext("pubDate"))
        except (ValueError, TypeError):
            continue
        grupo = categoria or SECCIONES.get(enlace.split("/")[3] if enlace.count("/") > 3 else "")
        if not (titulo and grupo and enlace.startswith("https://")):
            continue
        resumen = limpiar(item.findtext("description"), 220)
        texto = f"{titulo} {resumen}"
        tickers = [s for patron, s in TICKERS if re.search(rf"(?<!\w)(?:{patron})(?!\w)", texto)]
        noticias.append({
            "titulo": titulo, "resumen": resumen, "url": enlace, "fuente": fuente, "categoria": grupo,
            "fecha": fecha.strftime("%Y-%m-%dT%H:%M:%SZ"), "tickers": tickers[:3],
        })
    return noticias


def main():
    salida = Path(sys.argv[1])
    nuevas = []
    for url, fuente, categoria in FEEDS:
        try:
            leidas = leer_feed(url, fuente, categoria)
            print(f"{fuente} ({categoria or 'por sección'}): {len(leidas)}")
            nuevas += leidas
        except Exception as error:  # un feed caído no debe tumbar los demás
            print(f"AVISO {fuente}: {type(error).__name__}: {error}", file=sys.stderr)
    if not nuevas:
        sys.exit("Ninguna fuente respondió: se conserva el archivo anterior.")

    anteriores = []
    if len(sys.argv) > 2:
        try:
            anteriores = json.loads(Path(sys.argv[2]).read_text(encoding="utf-8"))["noticias"]
        except (OSError, ValueError, KeyError):
            pass

    ahora = datetime.now(timezone.utc)
    limite = (ahora - timedelta(hours=MAX_HORAS)).strftime("%Y-%m-%dT%H:%M:%SZ")
    tope = (ahora + timedelta(minutes=15)).strftime("%Y-%m-%dT%H:%M:%SZ")
    vistas, cuenta, final = set(), {}, []
    # sorted es estable: ante la misma fecha gana la versión recién leída.
    for n in sorted(nuevas + anteriores, key=lambda n: n["fecha"], reverse=True):
        claves = {n["url"], n["titulo"].lower()}
        if claves & vistas or not limite <= n["fecha"] <= tope or cuenta.get(n["categoria"], 0) >= MAX_POR_CATEGORIA:
            continue
        vistas |= claves
        cuenta[n["categoria"]] = cuenta.get(n["categoria"], 0) + 1
        final.append(n)
    if not final:
        sys.exit("No hay noticias recientes: se conserva el archivo anterior.")
    datos = {"actualizado": ahora.strftime("%Y-%m-%dT%H:%M:%SZ"), "noticias": final}
    salida.write_text(json.dumps(datos, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(f"Total: {len(final)} {cuenta}")


if __name__ == "__main__":
    main()
