import gsap from 'gsap';
import * as THREE from 'three';
import { iceMaterial } from './material.ts';
import { shatter, type Point } from './shards.ts';

export interface BlockState {
  readonly amount: string;
  /** How much of the block is in dispute, from 0 to 1. */
  readonly disputedShare: number;
  readonly ice: 'all' | 'disputed' | 'none';
}

const WATER = '#0E3440';
const MARIGOLD = '#F2A516';
const DISPUTE = '#C2341D';
const PALE = '#EAF5F9';
const DEEP = ['#2E7C93', '#12485A'] as const;
/** Height of the ice where shards meet, and how far each peak rises above that. */
const SEAM = 26;
const PEAK = 34;
const MELT_SECONDS = 1.4;
const FREEZE_SECONDS = 0.8;

/** The same corner always gets the same height, so neighbouring shards meet without gaps. */
function seamHeight(x: number, y: number): number {
  const wave = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453;
  return SEAM + (wave - Math.floor(wave)) * 16;
}

type Floor = THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;

interface ShardMesh {
  readonly mesh: THREE.Mesh;
  readonly disputed: boolean;
  readonly x: number;
}

/** Draws only when something changes, so an idle page costs nothing. */
export class IceScene {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.OrthographicCamera();
  private readonly ice = iceMaterial(null);
  private readonly heldIce = iceMaterial(DISPUTE);
  /** What lies under the ice, and what shows once it has cleared. */
  private readonly free = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ toneMapped: false }));
  private readonly frozen = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ toneMapped: false }));
  /** Everything left of this line has thawed. */
  private readonly thaw = new THREE.Plane(new THREE.Vector3(1, 0, 0), 0);
  private shards: readonly ShardMesh[] = [];
  private width = 1;
  private height = 1;
  private state: BlockState | null = null;
  private frame = 0;
  private moving: gsap.core.Timeline | null = null;
  private readonly canvas: HTMLCanvasElement;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.localClippingEnabled = true;
    this.frozen.material.clippingPlanes = [this.thaw];
    this.scene.add(this.free, this.frozen);
  }

  resize(width: number, height: number) {
    if (width === this.width && height === this.height) return;
    this.width = width;
    this.height = height;
    this.renderer.setSize(width, height, false);
    Object.assign(this.camera, { left: 0, right: width, top: height, bottom: 0, near: -500, far: 1000 });
    this.camera.position.z = 200;
    this.camera.updateProjectionMatrix();
    if (this.state) this.show(this.state, false);
  }

  /** The light follows the pointer, which makes the facets glint. */
  point(x: number, y: number) {
    const light = new THREE.Vector3((x - 0.5) * 1400, (0.5 - y) * 1100 + 150, 600);
    this.icy((u) => { u['light']!.value = light; });
    this.draw();
  }

  /** Changes a setting on both kinds of ice. */
  private icy(change: (uniforms: THREE.ShaderMaterial['uniforms']) => void) {
    [this.ice, this.heldIce].forEach((material) => change(material.uniforms));
  }

  show(next: BlockState, animate: boolean) {
    const previous = this.state;
    this.state = next;
    this.paint(this.free, next.amount, [MARIGOLD, MARIGOLD], WATER, -4);
    this.paint(this.frozen, next.amount, DEEP, PALE, -2);
    this.icy((u) => { u['under']!.value = this.frozen.material.map; u['size']!.value.set(this.width, this.height); });
    this.build(next.disputedShare);
    const edge = this.width * (next.ice === 'all' ? 0 : next.ice === 'none' ? 1 : 1 - next.disputedShare);
    const leaving = this.shards.filter((s) => next.ice === 'none' || (next.ice === 'disputed' && !s.disputed));
    const settle = () => {
      leaving.forEach((s) => { s.mesh.visible = false; });
      this.thaw.constant = -edge;
      this.draw();
    };
    if (animate && previous?.ice === 'all' && next.ice !== 'all') this.melt(leaving, edge, settle);
    else if (animate && previous?.ice === 'none' && next.ice === 'all') this.freeze(settle);
    else settle();
  }

  /** The ice breaks and falls away from left to right, stopping at `edge`. */
  private melt(leaving: readonly ShardMesh[], edge: number, settle: () => void) {
    const line = { x: 0 };
    const delay = (i: number) => (leaving[i]!.x / this.width) * MELT_SECONDS * 0.7;
    this.thaw.constant = 0;
    this.moving = gsap.timeline({ onUpdate: () => this.draw(), onComplete: settle })
      .to(line, { x: edge, duration: MELT_SECONDS, ease: 'none', onUpdate: () => { this.thaw.constant = -line.x; } }, 0)
      .to(leaving.map((s) => s.mesh.scale), { x: 0.001, y: 0.001, z: 0.001, duration: 0.5, ease: 'power2.in', stagger: delay }, 0)
      .to(leaving.map((s) => s.mesh.position), { y: '-=40', duration: 0.5, ease: 'power2.in', stagger: delay }, 0);
  }

  /** Ice snaps shut from right to left. */
  private freeze(settle: () => void) {
    const line = { x: this.width };
    const delay = (i: number) => (1 - this.shards[i]!.x / this.width) * FREEZE_SECONDS * 0.6;
    this.thaw.constant = -this.width;
    this.moving = gsap.timeline({ onUpdate: () => this.draw(), onComplete: settle })
      .to(line, { x: 0, duration: FREEZE_SECONDS, ease: 'none', onUpdate: () => { this.thaw.constant = -line.x; } }, 0)
      .from(this.shards.map((s) => s.mesh.scale), { x: 0.001, y: 0.001, z: 0.001, duration: 0.35, ease: 'power3.out', stagger: delay }, 0);
  }

  private paint(plane: Floor, amount: string, [top, bottom]: readonly [string, string], ink: string, z: number) {
    const ratio = this.renderer.getPixelRatio();
    const picture = document.createElement('canvas');
    picture.width = Math.max(1, Math.round(this.width * ratio));
    picture.height = Math.max(1, Math.round(this.height * ratio));
    const pen = picture.getContext('2d')!;
    pen.scale(ratio, ratio);
    const shade = pen.createLinearGradient(0, 0, this.width * 0.4, this.height);
    shade.addColorStop(0, top);
    shade.addColorStop(1, bottom);
    pen.fillStyle = shade;
    pen.fillRect(0, 0, this.width, this.height);
    const size = Math.min(84, Math.max(30, this.width * 0.078));
    pen.fillStyle = ink;
    pen.font = `600 ${size}px "Familjen Grotesk Variable", sans-serif`;
    pen.textBaseline = 'middle';
    pen.fillText(amount, Math.max(20, this.width * 0.045), this.height * 0.52, this.width * 0.9);
    plane.material.map?.dispose();
    plane.material.map = new THREE.CanvasTexture(picture);
    plane.material.map.colorSpace = THREE.SRGBColorSpace;
    plane.material.needsUpdate = true;
    plane.scale.set(this.width, this.height, 1);
    plane.position.set(this.width / 2, this.height / 2, z);
  }

  private build(disputedShare: number) {
    this.clearShards();
    const pieces = shatter(this.width, this.height, disputedShare, Math.max(64, this.width / 11));
    this.shards = pieces.map(({ outline, centre, disputed }, i) => {
      const mesh = new THREE.Mesh(this.cut(outline, centre, i), disputed ? this.heldIce : this.ice);
      mesh.position.set(centre[0], centre[1], 0);
      this.scene.add(mesh);
      return { mesh, disputed, x: centre[0] };
    });
  }

  /** One shard: a small table on top, sloping faces down to the seams, as cut ice has. */
  private cut(outline: readonly Point[], [cx, cy]: Point, index: number): THREE.BufferGeometry {
    const lean = index * 2.399;
    const [tx, ty] = [Math.cos(lean) * 0.16, Math.sin(lean) * 0.16];
    const rim = outline.map(([x, y]) => [x - cx, y - cy, seamHeight(Math.round(x), Math.round(y))] as const);
    const table = rim.map(([x, y]) => [x * 0.52, y * 0.52, SEAM + PEAK * 0.7 + x * tx + y * ty] as const);
    const corners: number[] = [];
    const frost: number[] = [];
    rim.forEach((a, i) => {
      const n = (i + 1) % rim.length;
      const [b, c, d] = [rim[n]!, table[i]!, table[n]!];
      corners.push(...a, ...b, ...d, ...a, ...d, ...c, 0, 0, SEAM + PEAK * 0.7, ...c, ...d);
      const [slope, top] = [((index * 7 + i * 3) % 10) / 10, (index % 5) / 8];
      frost.push(...Array<number>(6).fill(slope), ...Array<number>(3).fill(top));
    });
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(corners, 3));
    geometry.setAttribute('frost', new THREE.Float32BufferAttribute(frost, 1));
    geometry.computeVertexNormals();
    return geometry;
  }

  private clearShards() {
    this.moving?.kill();
    this.moving = null;
    this.shards.forEach(({ mesh }) => {
      this.scene.remove(mesh);
      mesh.geometry.dispose();
    });
    this.shards = [];
  }

  private draw() {
    if (this.frame) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      this.renderer.render(this.scene, this.camera);
    });
  }

  dispose() {
    cancelAnimationFrame(this.frame);
    this.clearShards();
    [this.free, this.frozen].forEach(({ material }) => { material.map?.dispose(); material.dispose(); });
    this.ice.dispose();
    this.heldIce.dispose();
    this.renderer.dispose();
  }
}
