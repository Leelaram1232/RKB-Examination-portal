import { BoxGeometry, BufferGeometry, CanvasTexture, CylinderGeometry, Float32BufferAttribute, Group, LatheGeometry, Mesh, MeshPhysicalMaterial, MeshStandardMaterial, PlaneGeometry, RepeatWrapping, SRGBColorSpace, Vector2, type Material } from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { GOLD, INK, PAPER } from './stage';

export const solid = (color: number, roughness = 0.75, metalness = 0) => new MeshStandardMaterial({ color, roughness, metalness });
/** Painted or lacquered: a clear coat over the colour. */
export const lacquer = (color: number) => new MeshPhysicalMaterial({ color, roughness: 0.45, clearcoat: 0.8, clearcoatRoughness: 0.2 });
export const metal = (color: number, roughness = 0.3) => new MeshStandardMaterial({ color, roughness, metalness: 0.9 });
/** With soft edges, so that they catch the light. */
export const block = (w: number, h: number, d: number, r: number, m: Material | Material[]) => new Mesh(new RoundedBoxGeometry(w, h, d, 3, r), m);
export function put<T extends Mesh | Group>(parent: Group, o: T, x = 0, y = 0, z = 0) {
  o.position.set(x, y, z);
  if (o instanceof Mesh) o.castShadow = o.receiveShadow = true;
  parent.add(o);
  return o;
}

/** Something drawn with a 2D pen, as the skin of a thing. */
export function drawn(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d')!;
  draw(g);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 8;
  return { t, g };
}
export const FONT = '"IBM Plex Sans", sans-serif';

/** Always the same numbers, so that the picture does not change from visit to visit. */
export const dice = (seed: number) => () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };

export function wood(light = '#cda873', dark = '#8f6434') {
  const { t } = drawn(1024, 1024, (g) => {
    const r = dice(77);
    g.fillStyle = light; g.fillRect(0, 0, 1024, 1024);
    for (let plank = 0; plank < 4; plank++) {
      const top = plank * 256;
      g.fillStyle = r() > 0.5 ? 'rgba(255,240,210,.12)' : 'rgba(90,50,10,.08)'; g.fillRect(0, top, 1024, 256);
      g.save(); g.beginPath(); g.rect(0, top, 1024, 256); g.clip();
      const bend = r() * 6, knot = r() * 1024;
      for (let i = 0; i < 70; i++) {
        const y = top + r() * 256;
        g.strokeStyle = dark; g.globalAlpha = 0.05 + r() * 0.17; g.lineWidth = 0.6 + r() * 2.2;
        g.beginPath();
        for (let x = 0; x <= 1024; x += 32) g.lineTo(x, y + Math.sin(x / 210 + bend) * 9 + 26 * Math.exp(-(((x - knot) / 90) ** 2)) * Math.sign(y - top - 128));
        g.stroke();
      }
      g.restore();
      g.globalAlpha = 0.4; g.fillStyle = '#4b2f12'; g.fillRect(0, top, 1024, 2);
      g.globalAlpha = 1;
    }
  });
  t.wrapS = t.wrapT = RepeatWrapping;
  return t;
}

export function pencil() {
  const g = new Group(); // the point is at 0, 0, 0
  put(g, new Mesh(new CylinderGeometry(0.085, 0.085, 1.9, 6), lacquer(GOLD)), 0, 1.25);
  put(g, new Mesh(new CylinderGeometry(0.085, 0.03, 0.2, 24), solid(0xe3bf8a, 0.85)), 0, 0.2);
  put(g, new Mesh(new CylinderGeometry(0.03, 0.006, 0.1, 16), solid(INK, 0.4)), 0, 0.05);
  put(g, new Mesh(new CylinderGeometry(0.09, 0.09, 0.16, 24), metal(0xcfccc2, 0.25)), 0, 2.26);
  for (const y of [2.21, 2.26, 2.31]) put(g, new Mesh(new CylinderGeometry(0.094, 0.094, 0.018, 24), metal(0xa9a69c, 0.35)), 0, y);
  put(g, new Mesh(new CylinderGeometry(0.078, 0.084, 0.17, 24), solid(0xc9584d, 0.9)), 0, 2.42);
  return g;
}

/** A closed book lying flat. It stands on y = 0. */
export function book(hex: number, h: number, w = 1.45, d = 1.95) {
  const g = new Group(), cover = new MeshPhysicalMaterial({ color: hex, roughness: 0.62, sheen: 0.4 });
  const { t } = drawn(8, 128, (c) => { c.fillStyle = '#f4eedd'; c.fillRect(0, 0, 8, 128); c.fillStyle = 'rgba(120,100,60,.28)'; for (let y = 2; y < 128; y += 4) c.fillRect(0, y, 8, 1); });
  put(g, new Mesh(new BoxGeometry(w - 0.1, h * 0.74, d - 0.09), new MeshStandardMaterial({ map: t, roughness: 0.95 })), 0.02, h / 2);
  put(g, block(w, h * 0.14, d, 0.015, cover), 0, h * 0.07);
  put(g, block(w, h * 0.14, d, 0.015, cover), 0, h * 0.93);
  put(g, block(0.07, h, d, 0.03, cover), -w / 2 + 0.02, h / 2);
  put(g, new Mesh(new BoxGeometry(0.004, h * 0.3, d * 0.5), metal(GOLD, 0.35)), -w / 2 - 0.017, h / 2);
  return g;
}

/** An open laptop. `screen` is the picture on it; `lid` turns from 0 (open) to 1.9 (closed). */
export function laptop(screen: CanvasTexture) {
  const g = new Group(), body = metal(0xc6c6c4, 0.42), W = 2.7, D = 1.8;
  put(g, block(W, 0.09, D, 0.04, body), 0, 0.055);
  const { t: keys } = drawn(1080, 720, (c) => {
    c.fillStyle = '#c3c3c1'; c.fillRect(0, 0, 1080, 720);
    c.fillStyle = '#23231f'; c.beginPath(); c.roundRect(80, 40, 920, 360, 14); c.fill();
    c.fillStyle = '#3d3d38';
    for (let row = 0; row < 5; row++) for (let k = 0; k < 14; k++) { if (row === 4 && k > 3 && k < 9) continue; c.beginPath(); c.roundRect(92 + k * 64.5, 52 + row * 69, 57, 60, 7); c.fill(); }
    c.beginPath(); c.roundRect(92 + 4 * 64.5, 52 + 4 * 69, 57 + 4 * 64.5, 60, 7); c.fill();
    c.strokeStyle = '#a5a5a2'; c.lineWidth = 3; c.beginPath(); c.roundRect(370, 440, 340, 230, 14); c.stroke();
  });
  put(g, new Mesh(new PlaneGeometry(W - 0.12, D - 0.12), new MeshStandardMaterial({ map: keys, roughness: 0.6, metalness: 0.3 })), 0, 0.102).rotation.x = -Math.PI / 2;
  const lid = put(g, new Group(), 0, 0.1, -D / 2 + 0.03);
  put(lid, block(W, D, 0.06, 0.03, body), 0, D / 2, -0.03);
  put(lid, new Mesh(new PlaneGeometry(W - 0.06, D - 0.06), solid(0x171715, 0.25)), 0, D / 2, 0.002);
  const face = put(lid, new Mesh(new PlaneGeometry(W - 0.2, D - 0.24), new MeshStandardMaterial({ color: 0, emissive: 0xffffff, emissiveMap: screen, emissiveIntensity: 0.95, roughness: 0.2 })), 0, D / 2 + 0.02, 0.005);
  face.castShadow = face.receiveShadow = false;
  lid.rotation.x = -0.3;
  return { group: g, lid };
}

/** A desk lamp. It stands on y = 0 and shines to +x. */
export function lamp() {
  const g = new Group(), paint = lacquer(INK), brass = metal(GOLD, 0.3);
  put(g, new Mesh(new CylinderGeometry(0.42, 0.45, 0.07, 48), paint), 0, 0.035);
  const rod = (x1: number, y1: number, x2: number, y2: number) => { const m = put(g, new Mesh(new CylinderGeometry(0.026, 0.026, Math.hypot(x2 - x1, y2 - y1), 16), brass), (x1 + x2) / 2, (y1 + y2) / 2); m.rotation.z = -Math.atan2(x2 - x1, y2 - y1); };
  rod(0, 0.05, -0.28, 1.25); rod(-0.28, 1.25, 0.5, 1.95);
  put(g, new Mesh(new CylinderGeometry(0.06, 0.06, 0.12, 20), paint), -0.28, 1.25).rotation.x = Math.PI / 2;
  const head = put(g, new Group(), 0.5, 1.95);
  head.rotation.z = 0.35;
  const shade = put(head, new Mesh(new LatheGeometry([[0.05, 0.2], [0.13, 0.17], [0.2, 0.05], [0.36, -0.22], [0.35, -0.22], [0.18, 0.04], [0.05, 0.14]].map(([x, y]) => new Vector2(x, y)), 48), paint));
  (shade.material as Material).side = 2;
  const bulb = new MeshStandardMaterial({ color: 0xfff6e0, emissive: 0xffd98a, emissiveIntensity: 0, roughness: 0.4 });
  const b = put(head, new Mesh(new CylinderGeometry(0.11, 0.13, 0.1, 24), bulb), 0, -0.07); b.castShadow = false;
  return { group: g, head, bulb };
}

/** The gold seal with RKB on it. It lies flat, its face to +z. */
export function seal(r = 0.42) {
  const g = new Group(), n = 120, edge: Vector2[] = [];
  // Wax runs a little unevenly.
  for (let i = 0; i <= n; i++) { const a = (i / n) * Math.PI * 2; edge.push(new Vector2(Math.cos(a), Math.sin(a)).multiplyScalar(r * (1 + 0.035 * Math.sin(a * 5 + 1) + 0.025 * Math.sin(a * 9)))); }
  const wax = new MeshPhysicalMaterial({ color: GOLD, roughness: 0.36, metalness: 0.55, clearcoat: 0.6, clearcoatRoughness: 0.3 });
  const pos: number[] = [], idx: number[] = [], rings = [[1, 0], [1.0, 0.05], [0.93, 0.095], [0.82, 0.1], [0.76, 0.066], [0, 0.062]];
  rings.forEach(([k, z]) => edge.forEach((p) => pos.push(p.x * k, p.y * k, z)));
  for (let ring = 0; ring < rings.length - 1; ring++) for (let i = 0; i < n; i++) { const a = ring * (n + 1) + i, b = a + n + 1; idx.push(a, a + 1, b, a + 1, b + 1, b); }
  const shape = new BufferGeometry();
  shape.setAttribute('position', new Float32BufferAttribute(pos, 3));
  shape.setIndex(idx); shape.computeVertexNormals();
  put(g, new Mesh(shape, wax));
  const { t } = drawn(512, 512, (c) => {
    c.textAlign = 'center'; c.textBaseline = 'middle'; c.font = `700 190px ${FONT}`;
    c.fillStyle = 'rgba(255,240,190,.9)'; c.fillText('RKB', 256, 268); c.fillStyle = '#6f4a06'; c.fillText('RKB', 256, 262);
    c.strokeStyle = '#8a6010'; c.lineWidth = 7; c.beginPath(); c.arc(256, 256, 232, 0, 7); c.stroke();
  });
  const print = put(g, new Mesh(new PlaneGeometry(r * 1.45, r * 1.45), new MeshStandardMaterial({ map: t, transparent: true, roughness: 0.5, metalness: 0.4 })), 0, 0, 0.066);
  print.castShadow = false;
  return g;
}

export const paperStuff = () => new MeshStandardMaterial({ color: PAPER, roughness: 0.95, side: 2 });
