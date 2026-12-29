import { BoxGeometry, CanvasTexture, CircleGeometry, CylinderGeometry, Group, Mesh, MeshStandardMaterial, SRGBColorSpace, TorusGeometry } from 'three';
import { block, book, drawn, FONT, lacquer, laptop, metal, pencil as makePencil, put, solid, wood } from './props';
import { createStage, ease, GOLD, INK, PAPER, STONE, type OpenScene } from './stage';

/** What the laptop shows: the next exam and its start. */
export interface DeskProps { exam?: string; starts?: number; running?: boolean }

const W = 3, H = 4, ROWS = 9, PX = 300; // the answer sheet, and how sharp its print is
const KEY = [2, 0, 3, 1, 1, 2, 0, 3, 1, 0, 2, 2, 3, 1, 0, 1, 3, 2]; // the bubbles that get filled
const at = (i: number, letter: number) => ({ x: (i < ROWS ? -1.05 : 0.45) + letter * 0.27, y: 0.95 - (i % ROWS) * 0.31 });

function print() {
  const c = document.createElement('canvas');
  c.width = W * PX; c.height = H * PX;
  const g = c.getContext('2d')!, px = (x: number) => (x + W / 2) * PX, py = (y: number) => (H / 2 - y) * PX;
  g.fillStyle = '#fffefa'; g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = '#f1b92d'; g.fillRect(px(-1.3), py(1.78), 2.6 * PX, 9);
  g.fillStyle = '#2b2b26'; g.font = `600 ${0.2 * PX}px "IBM Plex Sans", sans-serif`; g.fillText('Answer sheet', px(-1.3), py(1.48));
  g.fillStyle = '#d9d7cf'; g.fillRect(px(0.5), py(1.6), 0.8 * PX, 5); g.fillRect(px(0.5), py(1.45), 0.8 * PX, 5);
  g.textAlign = 'center'; g.textBaseline = 'middle';
  for (let i = 0; i < KEY.length; i++) {
    const { x, y } = at(i, 0);
    g.fillStyle = '#6d6b62'; g.font = `500 ${0.1 * PX}px "IBM Plex Sans", sans-serif`; g.fillText(String(i + 1), px(x - 0.24), py(y));
    for (let l = 0; l < 4; l++) {
      const b = at(i, l);
      g.beginPath(); g.arc(px(b.x), py(b.y), 0.095 * PX, 0, 7); g.strokeStyle = '#8b887c'; g.lineWidth = 3.5; g.stroke();
      g.fillStyle = '#8b887c'; g.font = `500 ${0.085 * PX}px "IBM Plex Sans", sans-serif`; g.fillText('ABCD'[l], px(b.x), py(b.y) + 2);
    }
  }
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** A desk before an exam: the answer sheet is being filled in, the laptop counts down to the next real exam, the clock has the right time. */
const openDesk: OpenScene<DeskProps> = (box, first, tooSlow) => {
  const stage = createStage(box, tooSlow, { shadow: 6.5, real: true, fov: 30 });
  stage.lights.sun.intensity = 2.6;
  let props = first;
  const world = new Group();
  stage.scene.add(world);

  const grain = wood(), top = new MeshStandardMaterial({ map: grain, roughness: 0.5, metalness: 0.02, bumpMap: grain, bumpScale: 0.6 });
  grain.repeat.set(0.13, 0.2);
  put(world, block(8.4, 0.22, 5.2, 0.07, top), 0.1, -0.11, 0.1);
  stage.scene.children.forEach((o) => { if (o instanceof Mesh) o.position.y = -0.55; }); // the shadow of the table

  const sheet = new Group(); // its own x and y lie on the table
  sheet.rotation.set(-Math.PI / 2, 0, 0.13);
  sheet.position.set(-1.95, 0.05, 0.15);
  world.add(sheet);
  const paper = solid(PAPER, 0.95);
  put(sheet, new Mesh(new BoxGeometry(W, H, 0.02), [paper, paper, paper, paper, new MeshStandardMaterial({ map: print(), roughness: 0.95 }), paper]));
  const under = put(sheet, new Mesh(new BoxGeometry(W, H, 0.02), solid(0xf3efe2, 0.95)), 0.1, -0.05, -0.025);
  under.rotation.z = -0.045;

  const dotShape = new CircleGeometry(0.1, 28), dotInk = solid(INK, 0.35, 0.2); // graphite shines a little
  const dots = KEY.map((l, i) => { const m = new Mesh(dotShape, dotInk), p = at(i, l); m.position.set(p.x, p.y, 0.0115); m.scale.setScalar(0.001); sheet.add(m); return m; });
  const pencil = makePencil();
  pencil.rotation.set(Math.PI / 2 - 0.62, 0, -0.55);
  sheet.add(pencil);

  const PXW = 1000, PXH = 624;
  const { t: screen, g } = drawn(PXW, PXH, () => {});
  let shown = '';
  const paintScreen = () => {
    const left = props.starts ? Math.max(0, Math.floor((props.starts - Date.now()) / 1000)) : 0, two = (n: number) => String(n).padStart(2, '0');
    const days = Math.floor(left / 86400), time = `${two(Math.floor(left / 3600) % 24)}:${two(Math.floor(left / 60) % 60)}:${two(left % 60)}`;
    const [small, big] = props.exam ? (props.running || !left ? ['Going on now', 'Start exam'] : [days ? `Starts in ${days} day${days > 1 ? 's' : ''}` : 'Starts in', time]) : ['Mock tests and entrance practice', 'Online exams'];
    const now = small + big + props.exam;
    if (now === shown) return;
    shown = now;
    g.fillStyle = '#fbfaf5'; g.fillRect(0, 0, PXW, PXH);
    g.fillStyle = '#2b2b26'; g.fillRect(0, 0, PXW, 92); g.fillStyle = '#f1b92d'; g.fillRect(0, 92, PXW, 8);
    g.textAlign = 'left'; g.textBaseline = 'middle'; g.fillStyle = '#fff'; g.font = `600 40px ${FONT}`; g.fillText('RKB Examination', 44, 48);
    g.textAlign = 'center'; g.fillStyle = '#2b2b26'; g.font = `600 50px ${FONT}`; g.fillText((props.exam ?? '').slice(0, 34), PXW / 2, 190, PXW - 80);
    g.fillStyle = '#6d6b62'; g.font = `500 42px ${FONT}`; g.fillText(small, PXW / 2, props.exam ? 282 : 250);
    g.fillStyle = props.running ? '#22714a' : '#2b2b26'; g.font = `700 138px ${FONT}`; g.fillText(big, PXW / 2, 410, PXW - 90);
    g.fillStyle = '#e9e5d8'; g.fillRect(120, 530, PXW - 240, 14);
    g.fillStyle = '#f1b92d'; g.fillRect(120, 530, (PXW - 240) * (props.exam ? Math.max(0.04, 1 - left / (7 * 86400)) : 0.35), 14);
    screen.needsUpdate = true;
  };
  paintScreen();
  const { group: machine, lid } = laptop(screen);
  put(world, machine, 1.75, 0, -0.75);
  machine.rotation.y = -0.2;

  const books = put(world, new Group(), 3.2, 0, 1.55);
  [[INK, 0.3, 0.32], [GOLD, 0.24, 0.12], [0x7b2d26, 0.18, 0.42]].reduce((y, [hex, h, turn]) => { const b = put(books, book(hex, h, 1.15, 1.6), 0, y, 0); b.rotation.y = turn; return y + h; }, 0);

  const clock = put(world, new Group(), 0.95, 0.52, 1.62);
  clock.rotation.set(-0.16, -0.1, 0);
  put(clock, new Mesh(new CylinderGeometry(0.5, 0.52, 0.2, 64), lacquer(INK))).rotation.x = Math.PI / 2;
  put(clock, new Mesh(new CircleGeometry(0.45, 48), solid(PAPER, 0.7)), 0, 0, 0.102);
  put(clock, new Mesh(new TorusGeometry(0.47, 0.035, 16, 64), metal(GOLD, 0.25)), 0, 0, 0.1);
  for (const x of [-0.26, 0.26]) put(clock, new Mesh(new CylinderGeometry(0.035, 0.02, 0.16, 16), metal(GOLD, 0.3)), x, -0.47).rotation.z = x > 0 ? 0.4 : -0.4;
  for (let i = 0; i < 12; i++) { const a = (i * Math.PI) / 6, m = put(clock, new Mesh(new BoxGeometry(0.018, i % 3 ? 0.045 : 0.08, 0.01), solid(i % 3 ? STONE : INK)), Math.sin(a) * 0.38, Math.cos(a) * 0.38, 0.106); m.rotation.z = -a; }
  const hand = (w: number, l: number, hex: number, z: number) => { const h = new Group(); put(h, new Mesh(new BoxGeometry(w, l, 0.012), solid(hex, 0.4)), 0, l / 2 - 0.04, z); clock.add(h); return h; };
  const hours = hand(0.036, 0.25, INK, 0.115), minutes = hand(0.026, 0.36, INK, 0.125), seconds = hand(0.012, 0.38, 0xb52a22, 0.135);

  let far = 1, dive = 0;
  stage.onSize((wide) => { far = Math.max(1.1, 1.95 / wide); });

  // One bubble: fly there, fill it with small strokes, go on. When all are filled, a clean sheet.
  let i = 0, time = 0, age = 0;
  const FLY = 0.5, FILL = 0.55, REST = 2.4;
  stage.onFrame((_t, dt) => {
    time += dt; age += dt;
    const done = i >= KEY.length, goal = done ? { x: 1.0, y: -1.75 } : at(i, KEY[i]);
    const flying = Math.min(1, time / FLY), filling = done ? 0 : Math.max(0, Math.min(1, (time - FLY) / FILL)), stroke = filling > 0 && filling < 1;
    pencil.position.x = ease(pencil.position.x, goal.x + (stroke ? Math.sin(time * 34) * 0.045 : 0), stroke ? 40 : 9, dt);
    pencil.position.y = ease(pencil.position.y, goal.y + (stroke ? Math.cos(time * 27) * 0.035 : 0), stroke ? 40 : 9, dt);
    pencil.position.z = 0.02 + Math.sin(flying * Math.PI) * 0.28 + (done ? 0.12 : 0);
    if (!done) { if (filling > 0) dots[i].scale.setScalar(Math.max(0.001, filling)); if (filling === 1) { i++; time = 0; } }
    else if (time > REST) { dots.forEach((d, k) => d.scale.setScalar(Math.max(0.001, 1 - Math.min(1, Math.max(0, time - REST - k * 0.03) * 4)))); if (time > REST + 1) { i = 0; time = 0; } }

    paintScreen();
    lid.rotation.x = -0.3 + 1.85 * Math.exp(-Math.max(0, age - 0.25) * 2.6); // opens by itself
    const now = new Date(), s = now.getSeconds() + now.getMilliseconds() / 1000, m = now.getMinutes() + s / 60;
    seconds.rotation.z = -(Math.floor(s) + Math.min(1, (s % 1) * 6)) * (Math.PI / 30);
    minutes.rotation.z = -m * (Math.PI / 30);
    hours.rotation.z = -((now.getHours() % 12) + m / 60) * (Math.PI / 6);

    // The camera comes in slowly, follows the mouse a little, and rises over the desk while the page is scrolled.
    const place = box.getBoundingClientRect();
    dive = ease(dive, Math.max(0, Math.min(1, -place.top / Math.max(1, place.height))), 7, dt);
    const come = 1 + 0.35 * Math.exp(-age * 1.6), k = far * come;
    stage.camera.position.set(0.1 + dive * -1.6, (5.6 + dive * 3.6) * k, (8.6 - dive * 5.2) * k);
    stage.camera.lookAt(0.1 - dive * 0.9, 0.1, 0.05);
    world.rotation.y = ease(world.rotation.y, stage.pointer.x * 0.16 - 0.06, 4, dt);
    world.rotation.x = ease(world.rotation.x, stage.pointer.y * 0.045, 4, dt);
    return true;
  });
  return { update(p) { props = p; }, close: stage.close };
};
export default openDesk;
