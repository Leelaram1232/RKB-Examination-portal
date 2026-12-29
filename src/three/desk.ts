import { BoxGeometry, CanvasTexture, CircleGeometry, ConeGeometry, CylinderGeometry, Group, Mesh, MeshStandardMaterial, SRGBColorSpace, TorusGeometry } from 'three';
import { createStage, ease, GOLD, INK, PAPER, STONE, type OpenScene } from './stage';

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

/** An answer sheet that is being filled in, a pencil, books and a clock with the right time. */
const openDesk: OpenScene<Record<string, never>> = (box, _props, tooSlow) => {
  const stage = createStage(box, tooSlow, { shadow: 5 });
  const solid = (hex: number, rough = 0.75) => new MeshStandardMaterial({ color: hex, roughness: rough });
  const add = (parent: Group, mesh: Mesh, x: number, y: number, z: number) => { mesh.position.set(x, y, z); mesh.castShadow = mesh.receiveShadow = true; parent.add(mesh); return mesh; };
  const world = new Group();
  stage.scene.add(world);

  const sheet = new Group(); // its own x and y lie on the table
  sheet.rotation.set(-Math.PI / 2, 0, 0.16);
  sheet.position.set(-0.35, 0.03, 0.1);
  world.add(sheet);
  const paper = solid(PAPER, 0.95);
  add(sheet, new Mesh(new BoxGeometry(W, H, 0.04), [paper, paper, paper, paper, new MeshStandardMaterial({ map: print(), roughness: 0.95 }), paper]), 0, 0, 0);
  const under = add(sheet, new Mesh(new BoxGeometry(W, H, 0.03), solid(0xf0ede3, 0.95)), 0.1, -0.06, -0.03);
  under.rotation.z = -0.05;

  const dotShape = new CircleGeometry(0.1, 28), dotInk = solid(INK, 0.6);
  const dots = KEY.map((l, i) => { const m = new Mesh(dotShape, dotInk), p = at(i, l); m.position.set(p.x, p.y, 0.0215); m.scale.setScalar(0.001); sheet.add(m); return m; });

  const pencil = new Group(); // its point is at 0, 0, 0
  const part = (m: Mesh, y: number) => add(pencil, m, 0, y, 0);
  part(new Mesh(new CylinderGeometry(0.085, 0.085, 1.9, 6), solid(GOLD, 0.45)), 1.25);
  part(new Mesh(new ConeGeometry(0.085, 0.3, 6), solid(0xe8c99a, 0.8)), 0.15).rotation.x = Math.PI;
  part(new Mesh(new ConeGeometry(0.03, 0.1, 6), solid(INK)), 0.05).rotation.x = Math.PI;
  part(new Mesh(new CylinderGeometry(0.09, 0.09, 0.14, 16), solid(0xb9b7ae, 0.3)), 2.26);
  part(new Mesh(new CylinderGeometry(0.083, 0.083, 0.16, 16), solid(0xc9584d)), 2.4);
  pencil.rotation.set(Math.PI / 2 - 0.62, 0, -0.55);
  sheet.add(pencil);

  const books = new Group();
  books.position.set(2.35, 0, -0.75);
  world.add(books);
  [[INK, 0.3, 0.12], [GOLD, 0.24, -0.1], [0x7a7768, 0.2, 0.22]].reduce((y, [hex, h, turn]) => {
    const book = new Group();
    book.position.y = y; book.rotation.y = turn;
    add(book, new Mesh(new BoxGeometry(1.35, h * 0.72, 1.86), solid(0xf6f2e6, 0.95)), 0.02, h / 2, 0);
    add(book, new Mesh(new BoxGeometry(1.45, h * 0.14, 1.95), solid(hex, 0.6)), 0, h * 0.07, 0);
    add(book, new Mesh(new BoxGeometry(1.45, h * 0.14, 1.95), solid(hex, 0.6)), 0, h * 0.93, 0);
    add(book, new Mesh(new BoxGeometry(0.06, h, 1.95), solid(hex, 0.6)), -0.72, h / 2, 0);
    books.add(book);
    return y + h;
  }, 0);

  const clock = new Group();
  clock.position.set(2.2, 0.62, 1.55);
  clock.rotation.set(-0.12, -0.42, 0);
  world.add(clock);
  add(clock, new Mesh(new CylinderGeometry(0.58, 0.58, 0.2, 48), solid(INK, 0.4)), 0, 0, 0).rotation.x = Math.PI / 2;
  add(clock, new Mesh(new CircleGeometry(0.51, 48), solid(PAPER, 0.9)), 0, 0, 0.102);
  add(clock, new Mesh(new TorusGeometry(0.55, 0.035, 12, 48), solid(GOLD, 0.35)), 0, 0, 0.1);
  for (let i = 0; i < 12; i++) { const a = (i * Math.PI) / 6, m = add(clock, new Mesh(new BoxGeometry(0.018, i % 3 ? 0.05 : 0.09, 0.01), solid(i % 3 ? STONE : INK)), Math.sin(a) * 0.43, Math.cos(a) * 0.43, 0.106); m.rotation.z = -a; }
  const hand = (w: number, l: number, hex: number, z: number) => { const g = new Group(); add(g, new Mesh(new BoxGeometry(w, l, 0.012), solid(hex)), 0, l / 2 - 0.04, z); clock.add(g); return g; };
  const hours = hand(0.036, 0.28, INK, 0.115), minutes = hand(0.026, 0.4, INK, 0.125), seconds = hand(0.012, 0.42, 0xb52a22, 0.135);

  stage.onSize((wide) => {
    const far = Math.max(1, 1.45 / wide);
    stage.camera.position.set(0.7, 7 * far, 6.2 * far);
    stage.camera.lookAt(0.62, 0.32, 0);
  });

  // One bubble: fly there, fill it with small strokes, go on. When all are filled, a clean sheet.
  let i = 0, time = 0;
  const FLY = 0.5, FILL = 0.55, REST = 2.4;
  stage.onFrame((_t, dt) => {
    time += dt;
    const done = i >= KEY.length, goal = done ? { x: 1.0, y: -1.75 } : at(i, KEY[i]);
    const flying = Math.min(1, time / FLY), filling = done ? 0 : Math.max(0, Math.min(1, (time - FLY) / FILL)), stroke = filling > 0 && filling < 1;
    pencil.position.x = ease(pencil.position.x, goal.x + (stroke ? Math.sin(time * 34) * 0.045 : 0), stroke ? 40 : 9, dt);
    pencil.position.y = ease(pencil.position.y, goal.y + (stroke ? Math.cos(time * 27) * 0.035 : 0), stroke ? 40 : 9, dt);
    pencil.position.z = 0.03 + Math.sin(flying * Math.PI) * 0.28 + (done ? 0.12 : 0);
    if (!done) { if (filling > 0) dots[i].scale.setScalar(Math.max(0.001, filling)); if (filling === 1) { i++; time = 0; } }
    else if (time > REST) { dots.forEach((d, k) => d.scale.setScalar(Math.max(0.001, 1 - Math.min(1, Math.max(0, time - REST - k * 0.03) * 4)))); if (time > REST + 1) { i = 0; time = 0; } }

    const now = new Date(), s = now.getSeconds() + now.getMilliseconds() / 1000, m = now.getMinutes() + s / 60;
    seconds.rotation.z = -(Math.floor(s) + Math.min(1, (s % 1) * 6)) * (Math.PI / 30);
    minutes.rotation.z = -m * (Math.PI / 30);
    hours.rotation.z = -((now.getHours() % 12) + m / 60) * (Math.PI / 6);
    world.rotation.y = ease(world.rotation.y, stage.pointer.x * 0.13, 4, dt);
    world.rotation.x = ease(world.rotation.x, stage.pointer.y * 0.05, 4, dt);
    return true;
  });
  return { update() {}, close: stage.close };
};
export default openDesk;
