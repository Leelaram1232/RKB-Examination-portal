import { BoxGeometry, CanvasTexture, Color, CylinderGeometry, DoubleSide, Group, InstancedMesh, Matrix4, Mesh, MeshStandardMaterial, PlaneGeometry, Quaternion, SRGBColorSpace, TorusGeometry, Vector3, Euler } from 'three';
import { createStage, ease, GOLD, INK, type OpenScene } from './stage';

export interface PodiumProps { places: number; party: number }
/** Place, where it stands, how high, colour of the medal. */
const STEPS: [number, number, number, number][] = [[1, 0, 1.5, GOLD], [2, -1.65, 1.05, 0xb8bbc0], [3, 1.65, 0.72, 0xb0743c]];

function numberOn(n: number) {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d')!;
  g.fillStyle = '#2b2b26'; g.fillRect(0, 0, 256, 256);
  g.fillStyle = n === 1 ? '#f1b92d' : '#fdfcf8'; g.font = '700 170px "IBM Plex Sans", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(String(n), 128, 138);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  return t;
}

/** The three best. The blocks rise, the first one last, and gold paper falls when the results go out. */
const openPodium: OpenScene<PodiumProps> = (box, props, tooSlow) => {
  const stage = createStage(box, tooSlow, { shadow: 5, fov: 30 });
  const solid = (hex: number, r = 0.55, metal = 0) => new MeshStandardMaterial({ color: hex, roughness: r, metalness: metal });
  const blocks = STEPS.slice(0, props.places).map(([n, x, high, hex]) => {
    const g = new Group(), medal = new Group();
    const body = new Mesh(new BoxGeometry(1.5, high, 1.25), solid(INK)), top = new Mesh(new BoxGeometry(1.56, 0.07, 1.31), solid(n === 1 ? GOLD : 0xf3efe4));
    const face = new Mesh(new PlaneGeometry(0.62, 0.62), new MeshStandardMaterial({ map: numberOn(n), roughness: 0.6 }));
    body.position.y = high / 2; top.position.y = high; face.position.set(0, high - 0.45, 0.63);
    const disc = new Mesh(new CylinderGeometry(0.34, 0.34, 0.07, 48), solid(hex, 0.3, 0.35)), ring = new Mesh(new TorusGeometry(0.34, 0.035, 12, 48), solid(hex, 0.25, 0.35)), core = new Mesh(new TorusGeometry(0.2, 0.018, 10, 40), solid(hex, 0.25, 0.35));
    disc.rotation.x = Math.PI / 2; core.position.z = 0.036;
    const back = core.clone(); back.position.z = -0.036;
    medal.add(disc, ring, core, back);
    medal.position.y = high + 0.62;
    for (const o of [body, top, disc, ring]) o.castShadow = o.receiveShadow = true;
    g.add(body, top, face, medal);
    g.position.set(x, -high - 0.1, 0);
    stage.scene.add(g);
    return { g, medal, high, wait: (4 - n) * 0.28 };
  });

  const N = 150, paper = new InstancedMesh(new PlaneGeometry(0.1, 0.16), new MeshStandardMaterial({ side: DoubleSide, roughness: 0.5 }), N);
  const bits = Array.from({ length: N }, () => ({ p: new Vector3(), v: new Vector3(), r: new Euler(), s: 0 }));
  const shades = [GOLD, INK, 0xfdfcf8, 0xc98a12].map((c) => new Color(c));
  bits.forEach((_, i) => paper.setColorAt(i, shades[i % shades.length]));
  paper.frustumCulled = false; paper.visible = false; paper.castShadow = true;
  stage.scene.add(paper);
  let party = props.party, falling = 0, time = 0;
  const throwPaper = () => {
    falling = 5; paper.visible = true;
    for (const b of bits) { b.p.set((Math.random() - 0.5) * 6, 2.6 + Math.random() * 3.2, (Math.random() - 0.5) * 2.5); b.v.set((Math.random() - 0.5) * 0.8, -0.7 - Math.random() * 0.9, (Math.random() - 0.5) * 0.5); b.r.set(Math.random() * 6, Math.random() * 6, 0); b.s = 3 + Math.random() * 5; }
    stage.redraw();
  };

  stage.onSize((wide) => { const far = Math.max(1, 1.9 / wide); stage.camera.position.set(0, 2.5 * far, 6.7 * far); stage.camera.lookAt(0, 1.12, 0); });
  const m = new Matrix4(), q = new Quaternion(), one = new Vector3(1, 1, 1), none = new Vector3(0, 0, 0);
  stage.onFrame((_t, dt) => {
    time += dt;
    for (const b of blocks) {
      if (time > b.wait) b.g.position.y = ease(b.g.position.y, 0, 5, dt);
      b.medal.rotation.y = Math.sin(time * 0.9 + b.g.position.x) * 0.55;
    }
    if (falling > 0) {
      falling -= dt;
      bits.forEach((b, i) => {
        if (b.p.y > 0.02) { b.p.addScaledVector(b.v, dt); b.p.x += Math.sin(time * 2 + i) * dt * 0.35; b.r.x += b.s * dt; b.r.y += b.s * 0.6 * dt; } else { b.p.y = 0.02; b.r.set(-Math.PI / 2, 0, b.r.z); }
        paper.setMatrixAt(i, m.compose(b.p, q.setFromEuler(b.r), falling > 0.5 ? one : none));
      });
      paper.instanceMatrix.needsUpdate = true;
      if (falling <= 0) paper.visible = false;
    }
    stage.scene.rotation.y = ease(stage.scene.rotation.y, stage.pointer.x * 0.12, 4, dt);
    return true;
  });
  return { update(next) { if (next.party !== party) { party = next.party; throwPaper(); } }, close: stage.close };
};
export default openPodium;
