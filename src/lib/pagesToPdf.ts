/**
 * Makes a PDF file of pages that are on the screen, without the print window. Each page becomes a sharp picture.
 * Only browsers built on Chrome (also the Android app) draw a page like this without losing letters or pictures.
 */
export const canMakePdf = () => /Chrom(e|ium)\/\d/.test(navigator.userAgent);

const dataUrls = new Map<string, Promise<string>>();
/** A picture or a font as text, because a page that is drawn cannot load anything. */
function asData(url: string) {
  if (url.startsWith('data:')) return Promise.resolve(url);
  const load = async (cache?: RequestCache) => {
    const reply = await fetch(url, { cache });
    if (!reply.ok) throw new Error('A picture of the paper could not be loaded. Please try again.');
    const blob = await reply.blob();
    return new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(blob);
    });
  };
  if (!dataUrls.has(url)) {
    const loading = load().catch(() => load('reload')); // the copy the browser kept may not be readable
    loading.catch(() => dataUrls.delete(url));
    dataUrls.set(url, loading);
  }
  return dataUrls.get(url)!;
}

/** The styles of this website, with the fonts of the formulas inside. */
async function styles() {
  const used = new Set([...document.fonts].filter((f) => f.status === 'loaded').map((f) => `${f.family.replace(/["']/g, '')}|${f.weight}|${f.style}`));
  const out: string[] = [];
  for (const sheet of document.styleSheets) {
    let rules: CSSRuleList;
    try { rules = sheet.cssRules; } catch { continue; } // a style of another website
    for (const rule of rules) {
      if (!(rule instanceof CSSFontFaceRule)) { out.push(rule.cssText); continue; }
      const s = rule.style, family = s.getPropertyValue('font-family').replace(/["']/g, '');
      const weight = (s.getPropertyValue('font-weight') || '400').replace('normal', '400').replace('bold', '700'), style = s.getPropertyValue('font-style') || 'normal';
      const url = /url\("?([^")]+\.woff2[^")]*|data:[^")]+)"?\)/.exec(s.getPropertyValue('src'))?.[1];
      const loaded = [`${family}|${weight}|${style}`, `${family}|${weight.replace('400', 'normal').replace('700', 'bold')}|${style}`].some((x) => used.has(x));
      if (!family.startsWith('KaTeX') || !loaded || !url) continue;
      out.push(`@font-face{font-family:${family};font-weight:${weight};font-style:${style};src:url("${await asData(new URL(url, sheet.href ?? document.baseURI).href)}")}`);
    }
  }
  return out.join('\n');
}

const XML = 'http://www.w3.org/1999/xhtml';

async function draw(page: HTMLElement, css: string, sharp: number) {
  const w = page.offsetWidth, h = page.offsetHeight, copy = page.cloneNode(true) as HTMLElement;
  await Promise.all([...copy.querySelectorAll('img')].map(async (i) => { i.src = await asData(i.src); i.removeAttribute('loading'); }));
  const root = document.createElementNS(XML, 'div'), style = document.createElementNS(XML, 'style');
  style.textContent = css;
  root.append(style, copy);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${Math.round(w * sharp)}" height="${Math.round(h * sharp)}" viewBox="0 0 ${w} ${h}"><foreignObject width="${w}" height="${h}">${new XMLSerializer().serializeToString(root)}</foreignObject></svg>`;
  const picture = new Image();
  picture.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  await picture.decode();
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(w * sharp);
  canvas.height = Math.round(h * sharp);
  const pen = canvas.getContext('2d')!;
  pen.fillStyle = '#fff';
  pen.fillRect(0, 0, canvas.width, canvas.height);
  pen.drawImage(picture, 0, 0);
  const jpeg = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/jpeg', 0.8));
  const size = { w: canvas.width, h: canvas.height };
  canvas.width = canvas.height = 0; // a phone has little memory
  if (!jpeg) throw new Error('The file could not be made. Please use Print.');
  return { ...size, points: [w * 0.75, h * 0.75], bytes: new Uint8Array(await jpeg.arrayBuffer()) };
}

export async function pagesToPdf(pages: HTMLElement[], title: string, onPage: (done: number) => void, exact = false): Promise<Blob> {
  const css = await styles(), parts: Uint8Array[] = [], places: number[] = [], text = new TextEncoder();
  let at = 0;
  const put = (x: string | Uint8Array) => { const b = typeof x === 'string' ? text.encode(x) : x; parts.push(b); at += b.length; };
  const object = (no: number, body: string, stream?: Uint8Array) => {
    places[no] = at;
    put(`${no} 0 obj\n${body}\n`);
    if (stream) { put('stream\n'); put(stream); put('\nendstream\n'); }
    put('endobj\n');
  };
  put('%PDF-1.4\n%\u00e2\u00e3\n');
  // Many pages are made a little less sharp, so the file can still be sent. Never an OMR sheet: its circles are read by a scanner.
  const sharp = (pages.length > 40 && !exact ? 150 : 200) / 96;
  for (const [i, page] of pages.entries()) {
    const p = await draw(page, css, sharp), no = 4 + i * 3, [w, h] = p.points.map((x) => x.toFixed(2));
    const show = text.encode(`q ${w} 0 0 ${h} 0 0 cm /P Do Q`);
    object(no, `<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${w} ${h}]/Resources<</XObject<</P ${no + 2} 0 R>>>>/Contents ${no + 1} 0 R>>`);
    object(no + 1, `<</Length ${show.length}>>`, show);
    object(no + 2, `<</Type/XObject/Subtype/Image/Width ${p.w}/Height ${p.h}/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode/Length ${p.bytes.length}>>`, p.bytes);
    onPage(i + 1);
  }
  const name = [...`\ufeff${title}`].flatMap((c) => c.split('')).map((c) => c.charCodeAt(0).toString(16).padStart(4, '0')).join('');
  object(1, '<</Type/Catalog/Pages 2 0 R/ViewerPreferences<</DisplayDocTitle true>>>>');
  object(2, `<</Type/Pages/Count ${pages.length}/Kids[${pages.map((_, i) => `${4 + i * 3} 0 R`).join(' ')}]>>`);
  object(3, `<</Title<${name}>>>`);
  const start = at, count = places.length;
  put(`xref\n0 ${count}\n0000000000 65535 f \n${places.slice(1).map((p) => `${String(p).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<</Size ${count}/Root 1 0 R/Info 3 0 R>>\nstartxref\n${start}\n%%EOF`);
  return new Blob(parts as BlobPart[], { type: 'application/pdf' });
}
