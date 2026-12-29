import { BoxGeometry, CircleGeometry, CylinderGeometry, Group, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, MeshStandardMaterial, PlaneGeometry, SpotLight, TorusGeometry } from 'three';
import { block, drawn, FONT, lamp, metal, pencil as makePencil, put, solid, wood } from './props';
import { createStage, ease, GOLD, INK, PAPER, STONE, type OpenScene } from './stage';

export interface EntranceProps { /** Everything is ready: the lamp on your desk goes on. */ lit: boolean }

/** You walk into the exam hall to your own desk. After that it stands still, the camera check needs the computer. */
const openEntrance: OpenScene<EntranceProps> = (box, first, tooSlow) => {
  const stage = createStage(box, tooSlow, { shadow: 7, real: true, fov: 38 });
  let props = first, light = 0, age = 0;
  const hall = new Group();
  stage.scene.add(hall);

  const boards = wood('#b99468', '#6f4c26');
  boards.repeat.set(5, 4);
  const ground = put(hall, new Mesh(new PlaneGeometry(26, 20), new MeshStandardMaterial({ map: boards, roughness: 0.45 })), 0, 0, -4);
  ground.rotation.x = -Math.PI / 2; ground.castShadow = false;
  const wall = put(hall, new Mesh(new PlaneGeometry(26, 8), solid(0xf1ead9, 0.95)), 0, 4, -11); wall.castShadow = false;
  put(hall, new Mesh(new BoxGeometry(26, 0.12, 0.06), metal(GOLD, 0.35)), 0, 1.5, -10.95);
  const { t: name } = drawn(1024, 200, (c) => { c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillStyle = '#2b2b26'; c.font = `700 104px ${FONT}`; c.fillText('RKB Examination Hall', 512, 100, 1000); });
  put(hall, new Mesh(new PlaneGeometry(6.6, 1.3), new MeshBasicMaterial({ map: name, transparent: true, toneMapped: false })), 0, 3.05, -10.9).castShadow = false;

  const clock = put(hall, new Group(), 5, 3.2, -10.8);
  put(clock, new Mesh(new CircleGeometry(0.62, 48), solid(PAPER, 0.8)));
  put(clock, new Mesh(new TorusGeometry(0.62, 0.06, 12, 48), solid(INK, 0.4)));
  const now = new Date();
  [[0.05, 0.34, ((now.getHours() % 12) + now.getMinutes() / 60) / 12], [0.035, 0.5, now.getMinutes() / 60]].forEach(([w, l, part]) => { const h = put(clock, new Group(), 0, 0, 0.03); put(h, new Mesh(new BoxGeometry(w, l, 0.02), solid(INK)), 0, l / 2 - 0.05); h.rotation.z = -part * Math.PI * 2; });

  // Tall windows: the light of the morning
  const pane = new MeshBasicMaterial({ color: 0xfff3d2 });
  for (const x of [-7.4, -4.9]) { put(hall, new Mesh(new PlaneGeometry(1.5, 2.6), pane), x, 3.5, -10.93).castShadow = false; put(hall, new Mesh(new BoxGeometry(0.06, 2.6, 0.05), solid(PAPER)), x, 3.5, -10.9); put(hall, new Mesh(new BoxGeometry(1.5, 0.06, 0.05), solid(PAPER)), x, 3.5, -10.9); }

  // The other desks
  const spots: [number, number][] = [];
  for (let row = 0; row < 4; row++) for (let c = -2; c <= 2; c++) if (row || c) spots.push([c * 2.7, -row * 2.3 - 0.3]);
  const oak = new MeshStandardMaterial({ map: wood(), roughness: 0.5 }), m4 = new Matrix4();
  const many = (g: BoxGeometry | CylinderGeometry, m: MeshStandardMaterial, at: [number, number, number][]) => {
    const mesh = new InstancedMesh(g, m, spots.length * at.length);
    spots.forEach(([x, z], i) => at.forEach(([dx, y, dz], k) => mesh.setMatrixAt(i * at.length + k, m4.makeTranslation(x + dx, y, z + dz))));
    mesh.castShadow = mesh.receiveShadow = true; mesh.frustumCulled = false;
    hall.add(mesh);
  };
  const steel = metal(0x55554f, 0.45);
  many(new BoxGeometry(1.75, 0.07, 1), oak, [[0, 1.0, 0]]);
  many(new CylinderGeometry(0.03, 0.03, 1, 10), steel, [[-0.8, 0.5, -0.42], [0.8, 0.5, -0.42], [-0.8, 0.5, 0.42], [0.8, 0.5, 0.42]]);
  many(new BoxGeometry(0.5, 0.012, 0.68), solid(PAPER, 0.95), [[0, 1.042, 0]]);
  many(new BoxGeometry(0.8, 0.06, 0.75), oak, [[0, 0.6, 1.0]]);
  many(new BoxGeometry(0.8, 0.5, 0.05), oak, [[0, 1.12, 1.36]]);

  // Yours
  const mine = put(hall, new Group(), 0, 0, 0.6);
  put(mine, block(2.9, 0.1, 1.5, 0.03, oak), 0, 1);
  for (const x of [-1.35, 1.35]) for (const z of [-0.62, 0.62]) put(mine, new Mesh(new CylinderGeometry(0.045, 0.045, 1, 12), steel), x, 0.5, z);
  const { t: sheet } = drawn(600, 800, (c) => {
    c.fillStyle = '#fffefa'; c.fillRect(0, 0, 600, 800); c.fillStyle = '#f1b92d'; c.fillRect(40, 36, 520, 8);
    c.fillStyle = '#2b2b26'; c.font = `600 40px ${FONT}`; c.fillText('Answer sheet', 40, 96); c.strokeStyle = '#8b887c'; c.lineWidth = 3;
    for (let r = 0; r < 11; r++) for (const side of [0, 1]) { c.fillStyle = '#6d6b62'; c.font = `500 20px ${FONT}`; c.fillText(String(r + 1 + side * 11), 46 + side * 270, 166 + r * 56); for (let l = 0; l < 4; l++) { c.beginPath(); c.arc(104 + side * 270 + l * 46, 159 + r * 56, 15, 0, 7); c.stroke(); } }
  });
  const paper = put(mine, new Mesh(new PlaneGeometry(0.88, 1.17), new MeshStandardMaterial({ map: sheet, roughness: 0.95 })), 0.1, 1.056, 0.05);
  paper.rotation.set(-Math.PI / 2, 0, 0.05);
  const pen = put(mine, makePencil(), 0.78, 1.09, 0.42);
  pen.scale.setScalar(0.42); pen.rotation.set(Math.PI / 2, 0, 0.25); pen.rotation.order = 'ZXY';
  const l = lamp();
  put(mine, l.group, -1.02, 1.05, -0.32).rotation.y = -0.45;
  l.group.scale.setScalar(0.66);
  const beam = new SpotLight(0xffd99a, 0, 6, 0.75, 0.7, 1.4);
  beam.position.set(-0.66, 2.2, -0.12); beam.target.position.set(0.15, 1, 0.1);
  beam.castShadow = true; beam.shadow.mapSize.set(512, 512); beam.shadow.bias = -0.002;
  mine.add(beam, beam.target);

  put(hall, new Mesh(new BoxGeometry(26, 0.35, 0.05), solid(STONE)), 0, 0.17, -10.95);
  let wide = 2;
  stage.onSize((w) => { wide = w; });
  const sun = stage.lights.sun;
  sun.position.set(-7, 8, 3);
  stage.onFrame((_t, dt) => {
    age += dt;
    const goal = props.lit ? 1 : 0;
    light = Math.abs(light - goal) < 0.004 ? goal : ease(light, goal, 3.2, dt);
    // Dusk until everything is ready
    sun.intensity = 0.55 + light * 1.7;
    stage.lights.sky.intensity = 0.12 + light * 0.3;
    stage.lights.soft.intensity = 0.06 + light * 0.12;
    stage.scene.environmentIntensity = 0.24 + light * 0.34;
    pane.color.setHex(0xfff3d2).multiplyScalar(0.5 + light * 0.5);
    beam.intensity = light * 34;
    l.bulb.emissiveIntensity = light * 2.4;
    const walk = Math.exp(-age * 1.25), narrow = Math.max(0, 1.9 - wide);
    stage.camera.position.set(0.55 - walk * 1.4, 2.55 + walk * 0.5 + narrow * 0.2, 4.1 + walk * 4.2 + narrow * 1.2);
    stage.camera.lookAt(0.15, 1.55, -2.4);
    return walk > 0.004 || light !== goal;
  });
  return { update(p) { props = p; stage.redraw(); }, close: stage.close };
};
export default openEntrance;
