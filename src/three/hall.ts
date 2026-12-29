import { BoxGeometry, CapsuleGeometry, Group, InstancedMesh, Matrix4, MeshBasicMaterial, MeshStandardMaterial, Raycaster, SphereGeometry, Vector2, Vector3, type BufferGeometry, type Material } from 'three';
import { AMBER, color, createStage, ease, GREEN, INK, RED, STONE, type OpenScene } from './stage';

export type SeatState = 'ok' | 'paused' | 'off';
export interface Seat { id: string; name: string; state: SeatState; warnings: number }
export interface HallProps { seats: Seat[]; onOpen: (id: string) => void }
const LOOK: Record<SeatState, number> = { ok: GREEN, paused: AMBER, off: RED };
const DX = 1.7, DZ = 1.75;

/** Every student at a desk. The colour of the screen tells how it goes. */
const openHall: OpenScene<HallProps> = (box, first, tooSlow) => {
  const stage = createStage(box, tooSlow, { shadow: 14, fov: 28 });
  let props = first, room: Group | null = null, spots: Vector3[] = [], parts: { mesh: InstancedMesh; local: Matrix4; state?: boolean }[] = [];
  let lift: number[] = [], hover = -1, turn = 0, goal = 0, deep = 1, broad = 1, drag: { x: number; from: number; far: boolean } | null = null;

  const label = document.createElement('div');
  label.className = 'pointer-events-none absolute left-0 top-0 z-10 rounded bg-foreground px-2 py-1 text-xs font-medium text-background opacity-0 transition-opacity';
  box.appendChild(label);

  const m = new Matrix4(), rays = new Raycaster(), spot = new Vector2(), v = new Vector3();
  const place = () => {
    for (const p of parts) {
      spots.forEach((s, i) => p.mesh.setMatrixAt(i, m.makeTranslation(s.x, s.y + lift[i], s.z).multiply(p.local)));
      p.mesh.instanceMatrix.needsUpdate = true;
    }
  };
  const paint = () => {
    for (const p of parts) if (p.state) { props.seats.forEach((s, i) => p.mesh.setColorAt(i, color(LOOK[s.state]))); if (p.mesh.instanceColor) p.mesh.instanceColor.needsUpdate = true; }
  };
  const build = () => {
    if (room) { stage.scene.remove(room); parts.forEach((p) => { p.mesh.geometry.dispose(); (p.mesh.material as Material).dispose(); p.mesh.dispose(); }); }
    const n = props.seats.length, cols = Math.min(12, Math.max(3, Math.ceil(Math.sqrt(n * 2)))), rows = Math.ceil(n / cols);
    room = new Group();
    parts = [];
    deep = rows; broad = Math.min(cols, n);
    lift = Array(n).fill(0);
    spots = props.seats.map((_, i) => new Vector3(((i % cols) - (broad - 1) / 2) * DX, 0, (Math.floor(i / cols) - (rows - 1) / 2) * DZ));
    const add = (g: BufferGeometry, mat: Material, x: number, y: number, z: number, rx = 0, state = false) => {
      const mesh = new InstancedMesh(g, mat, n);
      mesh.castShadow = mesh.receiveShadow = !state;
      mesh.frustumCulled = false;
      parts.push({ mesh, state, local: new Matrix4().makeRotationX(rx).setPosition(x, y, z) });
      room!.add(mesh);
    };
    const solid = (hex: number, r = 0.8) => new MeshStandardMaterial({ color: hex, roughness: r });
    add(new BoxGeometry(1.2, 0.06, 0.7), solid(0xf3efe4), 0, 0.72, 0);
    for (const x of [-0.54, 0.54]) add(new BoxGeometry(0.05, 0.7, 0.6), solid(STONE), x, 0.35, 0);
    add(new BoxGeometry(0.62, 0.03, 0.4), solid(INK, 0.5), 0, 0.77, -0.02); // laptop
    add(new BoxGeometry(0.62, 0.42, 0.03), solid(INK, 0.5), 0, 0.98, 0.24, 0.25);
    // The camera looks from behind the laptops, so their backs carry the colour.
    add(new BoxGeometry(0.56, 0.36, 0.012), new MeshBasicMaterial(), 0, 0.985, 0.262, 0.25, true);
    add(new CapsuleGeometry(0.2, 0.34, 4, 12), solid(0x8d8a7d), 0, 0.72, -0.62);
    add(new SphereGeometry(0.17, 20, 16), solid(0xcfae8c), 0, 1.24, -0.6);
    stage.scene.add(room);
    paint(); place();
    stage.onSize((wide) => {
      const far = Math.max(4.6, ((broad * DX + 1.2) * 1.2) / (0.68 * wide), deep * DZ + 2.4);
      stage.camera.position.set(0, far * 0.72, far * 1.15);
      stage.camera.lookAt(0, 0.35, 0);
    });
  };

  const find = (e: PointerEvent) => {
    const r = stage.canvas.getBoundingClientRect();
    rays.setFromCamera(spot.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), stage.camera);
    room?.updateMatrixWorld();
    let best = -1, near = Infinity;
    for (const p of parts) { const hit = rays.intersectObject(p.mesh)[0]; if (hit && hit.distance < near) { near = hit.distance; best = hit.instanceId ?? -1; } }
    return best;
  };
  const down = (e: PointerEvent) => { drag = { x: e.clientX, from: goal, far: false }; };
  const move = (e: PointerEvent) => {
    if (drag) {
      const d = e.clientX - drag.x;
      if (Math.abs(d) > 6) drag.far = true;
      if (drag.far) { goal = Math.max(-0.7, Math.min(0.7, drag.from + d * 0.005)); stage.redraw(); return; }
    }
    if (e.pointerType === 'touch') return;
    hover = find(e);
    stage.canvas.style.cursor = hover >= 0 ? 'pointer' : 'grab';
    stage.redraw();
  };
  const up = (e: PointerEvent) => { const tapped = drag && !drag.far; drag = null; if (tapped) { const i = find(e); if (i >= 0) props.onOpen(props.seats[i].id); } };
  const leave = () => { drag = null; hover = -1; stage.redraw(); };
  stage.canvas.addEventListener('pointerdown', down);
  stage.canvas.addEventListener('pointermove', move);
  stage.canvas.addEventListener('pointerup', up);
  stage.canvas.addEventListener('pointerleave', leave);
  stage.canvas.addEventListener('pointercancel', leave);

  build();
  stage.onFrame((t, dt) => {
    turn = ease(turn, goal, 8, dt);
    if (room) room.rotation.y = turn;
    let moves = Math.abs(turn - goal) > 0.001;
    props.seats.forEach((s, i) => {
      // A paused student waits for the teacher: the desk goes gently up and down.
      const to = i === hover ? 0.16 : s.state === 'paused' ? 0.07 + Math.sin(t * 3) * 0.07 : 0;
      const next = ease(lift[i], to, 12, dt);
      if (s.state === 'paused' || Math.abs(next - to) > 0.002) moves = true;
      lift[i] = next;
    });
    place();
    const s = props.seats[hover];
    label.style.opacity = s ? '1' : '0';
    if (s) {
      label.textContent = `${s.name}${s.warnings ? `, ${s.warnings} warning${s.warnings === 1 ? '' : 's'}` : ''}`;
      room!.updateMatrixWorld();
      v.set(spots[hover].x, 1.65, spots[hover].z).applyMatrix4(room!.matrixWorld).project(stage.camera);
      const x = Math.max(label.offsetWidth / 2, Math.min(box.clientWidth - label.offsetWidth / 2, ((v.x + 1) / 2) * box.clientWidth));
      label.style.transform = `translate(${x}px, ${((1 - v.y) / 2) * box.clientHeight}px) translate(-50%, -100%)`;
    }
    return moves;
  });

  return {
    update(next) {
      const same = next.seats.length === props.seats.length;
      props = next;
      if (same) paint(); else { hover = -1; build(); }
      stage.redraw();
    },
    close() { label.remove(); stage.close(); },
  };
};
export default openHall;
