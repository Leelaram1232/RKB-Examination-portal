import { BoxGeometry, CylinderGeometry, Group, Mesh, MeshStandardMaterial, PlaneGeometry } from 'three';
import { block, drawn, FONT, laptop, metal, put, seal, solid, wood } from './props';
import { createStage, ease, GOLD, PAPER, type OpenScene } from './stage';

export interface JourneyProps { /** 0 to 3 */ step: number }

/** The four steps to an exam as real things on a round table: the form, the fee, the hall ticket, the exam. The table turns to the step. */
const openJourney: OpenScene<JourneyProps> = (box, first, tooSlow) => {
  const stage = createStage(box, tooSlow, { shadow: 5, real: true, fov: 30 });
  let props = first, turn = -first.step * (Math.PI / 2), age = 0;
  const table = new Group();
  stage.scene.add(table);
  const grain = wood();
  grain.repeat.set(0.16, 0.16);
  const top = new Mesh(new CylinderGeometry(3.3, 3.3, 0.18, 96), [solid(0xa9793f, 0.55), new MeshStandardMaterial({ map: grain, roughness: 0.45 }), solid(0xa9793f)]);
  grain.repeat.set(1.4, 1.4);
  put(table, top, 0, -0.09);
  put(table, new Mesh(new CylinderGeometry(3.32, 3.32, 0.05, 96, 1, true), metal(GOLD, 0.3)), 0, -0.13);
  stage.scene.children.forEach((o) => { if (o instanceof Mesh) o.position.y = -0.4; });

  const holds = [0, 1, 2, 3].map((i) => { const h = new Group(), a = i * (Math.PI / 2); h.position.set(Math.sin(a) * 1.95, 0, Math.cos(a) * 1.95); h.rotation.y = a; table.add(h); const body = new Group(); h.add(body); return body; });
  const lean = (g: Group) => { g.rotation.x = -0.32; g.position.set(0, 0.92, 0); return g; };

  // 1 The form on a clipboard, with a photo
  const form = lean(put(holds[0], new Group()));
  put(form, block(1.42, 1.86, 0.07, 0.05, solid(0x5d4427, 0.7)));
  const { t: page } = drawn(600, 800, (c) => {
    c.fillStyle = '#fffefa'; c.fillRect(0, 0, 600, 800); c.fillStyle = '#f1b92d'; c.fillRect(44, 92, 512, 9);
    c.fillStyle = '#2b2b26'; c.font = `600 46px ${FONT}`; c.fillText('Registration', 44, 156);
    c.fillStyle = '#e8dfc6'; c.fillRect(400, 200, 156, 190); c.fillStyle = '#b98f63'; c.beginPath(); c.arc(478, 272, 38, 0, 7); c.fill(); c.fillStyle = '#2b2b26'; c.beginPath(); c.ellipse(478, 376, 66, 58, 0, Math.PI, 0); c.fill();
    ['Name', 'Class', 'Phone', 'Email', 'Address'].forEach((n, i) => { const y = 226 + i * 100, w = i < 2 ? 320 : 512; c.fillStyle = '#6d6b62'; c.font = `500 25px ${FONT}`; c.fillText(n, 44, y); c.fillStyle = '#d9d7cf'; c.fillRect(44, y + 48, w, 3); c.strokeStyle = '#27488f'; c.lineWidth = 5; c.beginPath(); for (let x = 0; x < w * 0.65; x += 6) c.lineTo(52 + x, y + 30 + Math.sin(x / 9 + i * 2) * 7 * Math.sin(x / 31 + i)); c.stroke(); });
    c.strokeStyle = '#22714a'; c.lineWidth = 9; c.strokeRect(44, 716, 36, 36); c.beginPath(); c.moveTo(50, 732); c.lineTo(62, 746); c.lineTo(90, 706); c.stroke();
  });
  put(form, new Mesh(new PlaneGeometry(1.26, 1.68), new MeshStandardMaterial({ map: page, roughness: 0.95 })), 0, -0.03, 0.04);
  put(form, block(0.5, 0.16, 0.09, 0.03, metal(0xc9c7be, 0.25)), 0, 0.88, 0.06);

  // 2 The fee: coins
  const money = holds[1], gold = metal(0xe9ad27, 0.28);
  const coinFace = drawn(256, 256, (c) => { c.fillStyle = '#e9b23a'; c.fillRect(0, 0, 256, 256); c.strokeStyle = '#9a6a0d'; c.lineWidth = 8; c.beginPath(); c.arc(128, 128, 104, 0, 7); c.stroke(); c.fillStyle = '#85590a'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.font = `700 150px ${FONT}`; c.fillText('₹', 128, 138); }).t;
  const face = new MeshStandardMaterial({ map: coinFace, metalness: 0.75, roughness: 0.32 }), coin = new CylinderGeometry(0.36, 0.36, 0.075, 64);
  ([[-0.55, 6], [0.28, 3]] as const).forEach(([x, n], s) => { for (let i = 0; i < n; i++) put(money, new Mesh(coin, [gold, face, face]), x + Math.sin(i * 4 + s) * 0.025, 0.04 + i * 0.079, 0.1 + Math.cos(i * 3) * 0.025).rotation.y = i * 1.3; });
  const spin = put(money, new Group(), 0.42, 0.98, 0.25);
  const flat = put(spin, new Mesh(coin, [gold, face, face])); flat.rotation.set(Math.PI / 2, Math.PI / 2, 0); flat.scale.setScalar(1.35);

  // 3 The hall ticket, approved
  const ticket = lean(put(holds[2], new Group()));
  const { t: card } = drawn(900, 600, (c) => {
    c.fillStyle = '#fffefa'; c.fillRect(0, 0, 900, 600); c.fillStyle = '#2b2b26'; c.fillRect(0, 0, 900, 110); c.fillStyle = '#f1b92d'; c.fillRect(0, 110, 900, 10);
    c.fillStyle = '#fff'; c.font = `600 52px ${FONT}`; c.fillText('Hall ticket', 44, 74); c.fillStyle = '#e8dfc6'; c.fillRect(44, 160, 170, 210); c.fillStyle = '#b98f63'; c.beginPath(); c.arc(129, 238, 42, 0, 7); c.fill(); c.fillStyle = '#2b2b26'; c.beginPath(); c.ellipse(129, 356, 72, 62, 0, Math.PI, 0); c.fill();
    ['Registration number', 'Exam', 'Date and time'].forEach((n, i) => { c.fillStyle = '#6d6b62'; c.font = `500 27px ${FONT}`; c.fillText(n, 256, 188 + i * 78); c.fillStyle = '#2b2b26'; c.fillRect(256, 204 + i * 78, 330 - i * 50, 15); });
    for (let x = 44, i = 0; x < 560; i++) { const w = 3 + ((i * 7) % 5) * 2; c.fillRect(x, 450, w, 96); x += w + 4 + ((i * 3) % 4) * 2; }
  });
  put(ticket, block(2.05, 1.38, 0.05, 0.03, [0, 1, 2, 3, 4, 5].map(() => solid(PAPER, 0.8))), 0, -0.12);
  put(ticket, new Mesh(new PlaneGeometry(2.0, 1.33), new MeshStandardMaterial({ map: card, roughness: 0.7 })), 0, -0.12, 0.027);
  const stamp = put(ticket, seal(0.32), 0.62, -0.42, 0.03);
  put(ticket, new Mesh(new BoxGeometry(1.2, 0.06, 0.5), solid(0x5d4427)), 0, -0.86, -0.1);

  // 4 The exam on a laptop
  const { t: screen } = drawn(1000, 624, (c) => {
    c.fillStyle = '#fbfaf5'; c.fillRect(0, 0, 1000, 624); c.fillStyle = '#2b2b26'; c.fillRect(0, 0, 1000, 80); c.fillStyle = '#f1b92d'; c.fillRect(0, 80, 1000, 7);
    c.fillStyle = '#fff'; c.font = `600 34px ${FONT}`; c.fillText('Question 12', 40, 52); c.fillText('02:41:08', 800, 52);
    c.fillStyle = '#2b2b26'; c.fillRect(40, 135, 560, 16); c.fillRect(40, 172, 430, 16);
    for (let i = 0; i < 4; i++) { const y = 262 + i * 86; if (i === 1) { c.fillStyle = '#fbefcb'; c.fillRect(30, y - 40, 610, 80); } c.beginPath(); c.arc(76, y, 23, 0, 7); c.lineWidth = 4; c.strokeStyle = '#2b2b26'; c.stroke(); c.fillStyle = '#2b2b26'; if (i === 1) c.fill(); c.fillStyle = i === 1 ? '#fff' : '#2b2b26'; c.font = `600 26px ${FONT}`; c.fillText('ABCD'[i], 67, y + 9); c.fillStyle = '#8b887c'; c.fillRect(130, y - 7, 300 - i * 34, 13); }
    for (let i = 0; i < 20; i++) { c.fillStyle = i < 11 ? '#1d7a45' : i < 13 ? '#7a35a8' : '#e3e0d5'; c.beginPath(); c.roundRect(690 + (i % 4) * 68, 140 + Math.floor(i / 4) * 68, 54, 54, 6); c.fill(); }
  });
  const { group: machine, lid } = laptop(screen);
  put(holds[3], machine, 0, 0, 0.1).scale.setScalar(0.74);

  stage.onSize((wide) => { const far = Math.max(1.08, 1.5 / wide); stage.camera.position.set(0, 3.7 * far, 8.4 * far); stage.camera.lookAt(0, 0.3, 0.3); });
  stage.onFrame((t, dt) => {
    age += dt;
    // The short way round
    const goal = -props.step * (Math.PI / 2), way = Math.atan2(Math.sin(goal - turn), Math.cos(goal - turn));
    turn += way * (1 - Math.exp(-3.6 * dt));
    table.rotation.y = turn + stage.pointer.x * 0.1;
    holds.forEach((h, i) => { const on = i === props.step ? 1 : 0; h.position.y = ease(h.position.y, on * 0.06, 5, dt); const s = ease(h.scale.x, on ? 1.12 : 0.82, 5, dt); h.scale.setScalar(s); });
    spin.rotation.y = t * 1.7;
    spin.position.y = 0.98 + Math.sin(t * 2) * 0.04;
    stamp.position.z = ease(stamp.position.z, props.step === 2 ? 0.03 : 0.9, props.step === 2 ? 7 : 3, dt);
    stamp.scale.setScalar(ease(stamp.scale.x, props.step === 2 ? 1 : 0.001, 8, dt));
    lid.rotation.x = ease(lid.rotation.x, props.step === 3 ? -0.3 : 1.25, 4, dt);
    return true;
  });
  return { update(p) { props = p; }, close: stage.close };
};
export default openJourney;
