import { BoxGeometry, BufferGeometry, Float32BufferAttribute, Group, Mesh, MeshStandardMaterial, PlaneGeometry } from 'three';
import { drawn, FONT, paperStuff, put, seal as makeSeal, solid } from './props';
import { createStage, type OpenScene } from './stage';

const W = 3.2, H = 2.1;
const smooth = (t: number, from: number, to: number) => { const p = Math.max(0, Math.min(1, (t - from) / (to - from))); return p * p * (3 - 2 * p); };
const flat = (points: number[]) => { const g = new BufferGeometry(); g.setAttribute('position', new Float32BufferAttribute(points, 3)); g.computeVertexNormals(); return g; };

/** The answer sheet folds, goes into its envelope, and the gold seal closes it. Once, then it stands still. */
const openEnvelope: OpenScene<Record<string, never>> = (box, _p, tooSlow) => {
  const stage = createStage(box, tooSlow, { shadow: 4, real: true, fov: 30 });
  const all = new Group();
  stage.scene.add(all);
  all.rotation.x = -0.5; all.position.set(0, 1.0, 0);

  const cream = new MeshStandardMaterial({ color: 0xdcb878, roughness: 0.9, side: 2 }), inner = new MeshStandardMaterial({ color: 0xb08c50, roughness: 0.95, side: 2 });
  put(all, new Mesh(new PlaneGeometry(W, H), inner), 0, 0, -0.05);
  const w = W / 2, h = H / 2;
  put(all, new Mesh(flat([-w, h, 0, -w, -h, 0, 0.12, -0.12, 0.02]), cream), 0, 0, 0.05);
  put(all, new Mesh(flat([w, -h, 0, w, h, 0, -0.12, -0.12, 0.02]), cream), 0, 0, 0.05);
  put(all, new Mesh(flat([-w, -h, 0, w, -h, 0, 0, 0.16, 0.03]), cream), 0, 0, 0.06);
  const flap = put(all, new Group(), 0, h, 0.05);
  put(flap, new Mesh(flat([-w, 0, 0, 0, -1.28, 0, w, 0, 0]), new MeshStandardMaterial({ color: 0xe3c48b, roughness: 0.85, side: 2 })));
  // The folded edges, a little darker
  const edge = solid(0xa9854c, 0.9), line = (to: Group, x1: number, y1: number, x2: number, y2: number, z: number) => { const m = put(to, new Mesh(new BoxGeometry(Math.hypot(x2 - x1, y2 - y1), 0.012, 0.004), edge), (x1 + x2) / 2, (y1 + y2) / 2, z); m.rotation.z = Math.atan2(y2 - y1, x2 - x1); m.castShadow = false; };
  line(flap, -w, 0, 0, -1.28, 0.004); line(flap, w, 0, 0, -1.28, 0.004);
  line(all, -w, -h, 0, 0.16, 0.085); line(all, w, -h, 0, 0.16, 0.085);

  const { t } = drawn(840, 640, (c) => {
    c.fillStyle = '#fffefa'; c.fillRect(0, 0, 840, 640); c.fillStyle = '#f1b92d'; c.fillRect(50, 40, 740, 9);
    c.fillStyle = '#2b2b26'; c.font = `600 46px ${FONT}`; c.fillText('Answer sheet', 50, 110);
    for (let r = 0; r < 9; r++) for (let s = 0; s < 3; s++) for (let l = 0; l < 4; l++) { c.beginPath(); c.arc(80 + s * 260 + l * 48, 170 + r * 50, 16, 0, 7); c.strokeStyle = '#8b887c'; c.lineWidth = 3; c.stroke(); if ((r * 7 + s * 5 + l) % 4 === 0) { c.fillStyle = '#2b2b26'; c.fill(); } }
  });
  const sheet = put(all, new Group(), 0, 0, 0);
  const upper = t.clone(), lower = t.clone();
  upper.repeat.set(1, 0.5); upper.offset.set(0, 0.5); lower.repeat.set(1, 0.5);
  const PW = 2.7, PH = 1.6;
  put(sheet, new Mesh(new PlaneGeometry(PW, PH), new MeshStandardMaterial({ map: lower, roughness: 0.95, side: 2 })), 0, -PH / 2);
  const fold = put(sheet, new Group());
  put(fold, new Mesh(new PlaneGeometry(PW, PH), new MeshStandardMaterial({ map: upper, roughness: 0.95 })), 0, PH / 2);
  put(fold, new Mesh(new PlaneGeometry(PW, PH), paperStuff()), 0, PH / 2, -0.006);

  const stamp = put(all, makeSeal(0.42), 0, -0.2, 0.1);

  stage.onSize((wide) => { const far = Math.max(1, 1.5 / wide); stage.camera.position.set(0, 3.1 * far, 7.6 * far); stage.camera.lookAt(0, 1.12, 0); });
  let age = 0;
  stage.onFrame((_t, dt) => {
    age += dt;
    const a = age - 0.3;
    fold.rotation.x = smooth(a, 0.2, 1.0) * (Math.PI - 0.03);
    // Down into the envelope, between its back and its front
    const enter = smooth(a, 1.0, 1.9);
    sheet.position.set(0, 1.95 - enter * 1.05, 0.55 * (1 - smooth(a, 0.7, 1.2)));
    sheet.visible = enter < 1 || a < 2.7;
    flap.rotation.x = Math.PI - smooth(a, 1.85, 2.6) * (Math.PI - 0.02);
    flap.position.z = 0.02 + smooth(a, 2.1, 2.6) * 0.06;
    const press = smooth(a, 2.6, 3.0);
    stamp.visible = a > 2.55;
    stamp.position.z = 0.1 + (1 - press) * 2.2;
    stamp.rotation.z = (1 - press) * 0.9;
    const hit = Math.max(0, a - 3.0), shake = hit ? Math.exp(-hit * 7) * Math.sin(hit * 38) : 0;
    all.position.z = -Math.abs(shake) * 0.12;
    all.rotation.y = Math.sin(Math.min(1, smooth(a, 0, 3)) * Math.PI) * 0.16 + shake * 0.03;
    // Light runs once over the gold
    stage.lights.sun.position.x = -4 + smooth(a, 3.1, 4.5) * 8;
    return a < 4.6;
  });
  return { update() {}, close: stage.close };
};
export default openEnvelope;
