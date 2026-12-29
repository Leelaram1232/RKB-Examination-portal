import {
  AmbientLight, Color, DirectionalLight, HemisphereLight, Mesh, PCFSoftShadowMap, PerspectiveCamera, PlaneGeometry, PMREMGenerator, Scene, ShadowMaterial, SRGBColorSpace, ACESFilmicToneMapping, WebGLRenderer,
  type BufferGeometry, type Material, type Object3D, type Texture,
} from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

/** The colours of the website. */
export const INK = 0x2b2b26, GOLD = 0xf1b92d, PAPER = 0xfdfcf8, GREEN = 0x22714a, AMBER = 0xe0a100, RED = 0xb52a22, STONE = 0xd9d7cf;

/** What a scene file gives to the page. */
export interface Show<P> { update(props: P): void; close(): void }
export type OpenScene<P> = (box: HTMLElement, props: P, tooSlow: () => void) => Show<P>;

/**
 * Light, shadow, size and the clock of a small scene. It draws only while it can be seen, and only while something moves.
 * When the computer is too slow for it, `tooSlow` puts the simple picture back.
 */
export function createStage(box: HTMLElement, tooSlow: () => void, view: { fov?: number; shadow?: number; /** Light from a whole room: metal shines, paper and wood look real. */ real?: boolean } = {}) {
  const renderer = new WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'low-power' });
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFSoftShadowMap;
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.75));
  const canvas = renderer.domElement;
  Object.assign(canvas.style, { position: 'absolute', inset: '0', width: '100%', height: '100%', touchAction: 'pan-y' });
  canvas.setAttribute('aria-hidden', 'true');
  box.appendChild(canvas);

  const scene = new Scene(), camera = new PerspectiveCamera(view.fov ?? 32, 1, 0.1, 200);
  const soft = new AmbientLight(0xffffff, view.real ? 0.15 : 0.7), sky = new HemisphereLight(0xffffff, 0xe9e2d0, view.real ? 0.35 : 1.1);
  scene.add(soft, sky);
  let room: Texture | null = null;
  if (view.real) {
    const maker = new PMREMGenerator(renderer), walls = new RoomEnvironment();
    room = maker.fromScene(walls, 0.04).texture;
    walls.dispose();
    maker.dispose();
    scene.environment = room;
    scene.environmentIntensity = 0.55;
    renderer.toneMapping = ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
  }
  const sun = new DirectionalLight(0xfff4dc, 2.1), reach = view.shadow ?? 6;
  sun.position.set(-4, 9, 5);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.radius = 5;
  Object.assign(sun.shadow.camera, { left: -reach, right: reach, top: reach, bottom: -reach, near: 0.5, far: 60 });
  sun.shadow.bias = -0.0006;
  const floor = new Mesh(new PlaneGeometry(200, 200), new ShadowMaterial({ opacity: 0.14 }));
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(sun, floor);

  let frame = 0, seen = true, closed = false, last = 0, moving = false, slow = 0, drawn = 0;
  let step: ((t: number, dt: number) => boolean) | null = null; // true: it moves on
  let fit: ((wide: number) => void) | null = null;
  const pointer = { x: 0, y: 0 };

  const draw = (now: number) => {
    frame = 0;
    if (closed || !seen || document.hidden) { last = 0; return; }
    const real = last ? now - last : 16, dt = Math.min(0.05, real / 1000);
    last = now;
    // The first frames build everything; after them ten slow ones in a row are too many.
    if (drawn++ > 20) { slow = real > 70 ? slow + 1 : 0; if (slow > 10) { tooSlow(); return; } }
    moving = step?.(now / 1000, dt) ?? false;
    renderer.render(scene, camera);
    if (moving) frame = requestAnimationFrame(draw); else last = 0;
  };
  const redraw = () => { if (!frame && !closed) frame = requestAnimationFrame(draw); };
  const size = () => {
    const w = box.clientWidth, h = box.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    fit?.(w / h);
    camera.updateProjectionMatrix();
    redraw();
  };
  const sizes = new ResizeObserver(size);
  sizes.observe(box);
  const eyes = new IntersectionObserver(([e]) => { seen = e.isIntersecting; if (seen) redraw(); });
  eyes.observe(box);
  const point = (e: PointerEvent) => {
    if (e.pointerType === 'touch') return;
    pointer.x = (e.clientX / innerWidth) * 2 - 1;
    pointer.y = (e.clientY / innerHeight) * 2 - 1;
    if (seen) redraw();
  };
  const lost = (e: Event) => { e.preventDefault(); tooSlow(); };
  addEventListener('pointermove', point, { passive: true });
  document.addEventListener('visibilitychange', redraw);
  canvas.addEventListener('webglcontextlost', lost);

  return {
    scene, camera, canvas, pointer, redraw, lights: { soft, sky, sun },
    onFrame(fn: typeof step) { step = fn; redraw(); },
    onSize(fn: (wide: number) => void) { fit = fn; size(); },
    close() {
      closed = true;
      cancelAnimationFrame(frame);
      sizes.disconnect(); eyes.disconnect();
      removeEventListener('pointermove', point);
      document.removeEventListener('visibilitychange', redraw);
      canvas.removeEventListener('webglcontextlost', lost);
      scene.traverse((o: Object3D & { geometry?: BufferGeometry; material?: Material | Material[] }) => {
        o.geometry?.dispose();
        for (const m of [o.material].flat()) if (m) { (m as Material & { map?: Texture | null }).map?.dispose(); m.dispose(); }
      });
      room?.dispose();
      renderer.dispose();
      renderer.forceContextLoss(); // browsers allow only a few at a time
      canvas.remove();
    },
  };
}

export const color = (hex: number) => new Color(hex);
/** Goes to its goal quickly at first, then slowly, the same at every speed of the computer. */
export const ease = (now: number, goal: number, speed: number, dt: number) => goal + (now - goal) * Math.exp(-speed * dt);
