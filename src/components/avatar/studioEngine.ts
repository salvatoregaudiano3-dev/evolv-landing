/**
 * Avatar Studio — real-time three.js engine (client only, lazy-loaded).
 * Kept framework-agnostic so the React layer stays thin and three.js is code-split.
 */
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";

export type EngineOptions = {
  reducedMotion: boolean;
  onYaw?: (deg: number) => void;
};

export type Tier = "high" | "low";

type IdleBone = { bone: THREE.Object3D; rest: THREE.Quaternion; ax: THREE.Vector3; ay: THREE.Vector3; az: THREE.Vector3 };

const HAIR_FRAG = /* glsl */ `
#include <map_fragment>
if (uTintOn > 0.5) {
  float l = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
  diffuseColor.rgb = uTint * clamp(l / uMeanLum, 0.0, 2.4);
}`;

export function detectTier(): Tier {
  const nav = navigator as Navigator & { deviceMemory?: number; connection?: { saveData?: boolean } };
  if (nav.connection?.saveData) return "low";
  if ((nav.deviceMemory ?? 8) <= 4) return "low";
  if ((nav.hardwareConcurrency ?? 8) <= 4) return "low";
  return "high";
}

export function webglAvailable(): boolean {
  try {
    const c = document.createElement("canvas");
    return !!(c.getContext("webgl2") || c.getContext("webgl"));
  } catch {
    return false;
  }
}

/** Mean linear luminance of the opaque texels of a hair texture — used to normalise the tint. */
function meanLuminance(tex: THREE.Texture): number {
  const img = tex.image as CanvasImageSource & { width: number; height: number };
  if (!img || !img.width) return 0.2;
  const s = 64;
  const c = document.createElement("canvas");
  c.width = c.height = s;
  const ctx = c.getContext("2d", { willReadFrequently: true });
  if (!ctx) return 0.2;
  ctx.drawImage(img, 0, 0, s, s);
  const d = ctx.getImageData(0, 0, s, s).data;
  const lin = (v: number) => Math.pow(v / 255, 2.2);
  let sum = 0;
  let n = 0;
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] < 200) continue;
    sum += 0.2126 * lin(d[i]) + 0.7152 * lin(d[i + 1]) + 0.0722 * lin(d[i + 2]);
    n++;
  }
  return n ? Math.max(0.01, sum / n) : 0.2;
}

export class StudioEngine {
  readonly tier: Tier;
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(24, 1, 0.05, 50);
  private turntable = new THREE.Group();
  private loader: GLTFLoader;
  private model: THREE.Object3D | null = null;
  private idle: IdleBone[] = [];
  private head: THREE.Object3D | null = null;
  private hairUniforms: { uTint: { value: THREE.Color }; uTintOn: { value: number }; uMeanLum: { value: number } } | null = null;
  private loadToken = 0;
  private visible = true;
  private raf = 0;
  private clock = new THREE.Clock();
  private yaw = 0;
  private yawTarget = 0;
  private view: "full" | "face" = "full";
  private camPos = new THREE.Vector3(0, 1, 5);
  private camLook = new THREE.Vector3(0, 0.9, 0);
  private camPosTarget = new THREE.Vector3(0, 1, 5);
  private camLookTarget = new THREE.Vector3(0, 0.9, 0);
  private height = 1.8;
  private ro: ResizeObserver;
  private drag: { id: number; x: number; yaw: number } | null = null;

  constructor(
    private host: HTMLElement,
    private opts: EngineOptions,
  ) {
    this.tier = detectTier();
    const r = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "high-performance" });
    r.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.tier === "high" ? 2 : 1.5));
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1.05;
    r.shadowMap.enabled = this.tier === "high";
    r.shadowMap.type = THREE.PCFSoftShadowMap;
    r.domElement.style.touchAction = "pan-y";
    r.domElement.setAttribute("aria-hidden", "true");
    r.domElement.dataset.testid = "avatar-canvas";
    host.appendChild(r.domElement);
    this.renderer = r;

    const pmrem = new THREE.PMREMGenerator(r);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.32;
    pmrem.dispose();

    // Cinematic three-point rig: warm key (EVOLV ember), cool rim, soft fill.
    const key = new THREE.DirectionalLight(0xffe0c2, 3.1);
    key.position.set(2.2, 4, 3);
    key.castShadow = this.tier === "high";
    key.shadow.mapSize.set(1024, 1024);
    key.shadow.normalBias = 0.03;
    Object.assign(key.shadow.camera, { left: -1.2, right: 1.2, top: 2.2, bottom: -0.3, near: 0.5, far: 12 });
    const rim = new THREE.DirectionalLight(0xc9d5ff, 2.3);
    rim.position.set(-3, 3.2, -3);
    const fill = new THREE.DirectionalLight(0xfff6ec, 0.35);
    fill.position.set(-2.4, 1.4, 3);
    this.scene.add(key, rim, fill);

    // Contact shadow (always) + real shadow map on capable devices.
    const blob = new THREE.Mesh(
      new THREE.CircleGeometry(0.62, 48),
      new THREE.MeshBasicMaterial({ map: radialTexture(), transparent: true, depthWrite: false, opacity: 0.8 }),
    );
    blob.rotation.x = -Math.PI / 2;
    blob.position.y = 0.002;
    const floor = new THREE.Mesh(new THREE.CircleGeometry(2.2, 64), new THREE.ShadowMaterial({ opacity: 0.38 }));
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    floor.visible = this.tier === "high";
    this.scene.add(blob, floor, this.turntable);

    this.loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);

    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(host);
    this.resize();
    this.bindPointer();
    this.loop();
  }

  /* ───────────── public API ───────────── */

  async load(src: string): Promise<void> {
    const token = ++this.loadToken;
    const gltf = await this.loader.loadAsync(src);
    if (token !== this.loadToken) {
      disposeTree(gltf.scene);
      return;
    }
    if (this.model) {
      this.turntable.remove(this.model);
      disposeTree(this.model);
    }
    const root = gltf.scene;
    this.hairUniforms = null;
    root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      m.castShadow = this.tier === "high";
      m.frustumCulled = false; // skinned bounds are from bind pose
      const mats = (Array.isArray(m.material) ? m.material : [m.material]) as THREE.MeshStandardMaterial[];
      for (const mat of mats) {
        if (mat.map) mat.map.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
        if (mat.name === "hair") this.setupHair(mat);
        if (mat.name === "head") mat.roughness = 0.55;
      }
    });
    this.model = root;
    this.turntable.add(root);
    // Pose and measure in model space (turntable at 0), then restore the user's rotation.
    this.turntable.rotation.y = 0;
    this.turntable.updateMatrixWorld(true);
    this.pose(root);
    const box = new THREE.Box3().setFromObject(root);
    this.height = box.max.y;
    this.turntable.rotation.y = this.yaw;
    this.frame(true);
    this.renderOnce();
  }

  setHairTint(hex: string | null) {
    if (!this.hairUniforms) return;
    this.hairUniforms.uTintOn.value = hex ? 1 : 0;
    if (hex) this.hairUniforms.uTint.value.set(hex);
    this.renderOnce();
  }

  hasHairMesh() {
    return !!this.hairUniforms;
  }

  setView(v: "full" | "face") {
    this.view = v;
    this.frame(this.opts.reducedMotion);
  }

  setYaw(deg: number) {
    this.yawTarget = THREE.MathUtils.degToRad(deg);
    if (this.opts.reducedMotion) this.yaw = this.yawTarget;
  }

  setVisible(v: boolean) {
    this.visible = v;
    if (v) this.clock.getDelta();
  }

  dispose() {
    cancelAnimationFrame(this.raf);
    this.ro.disconnect();
    this.loadToken++;
    if (this.model) disposeTree(this.model);
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.renderer.domElement.remove();
  }

  get canvas() {
    return this.renderer.domElement;
  }

  /* ───────────── internals ───────────── */

  private setupHair(mat: THREE.MeshStandardMaterial) {
    // Front faces only: the cards' back faces catch the cool rim light and read as grey slabs.
    mat.side = THREE.FrontSide;
    mat.alphaTest = 0.5;
    mat.alphaToCoverage = true;
    const uniforms = {
      uTint: { value: new THREE.Color("#3B2418") },
      uTintOn: { value: 0 },
      uMeanLum: { value: mat.map ? meanLuminance(mat.map) : 0.2 },
    };
    mat.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, uniforms);
      shader.fragmentShader = "uniform vec3 uTint;\nuniform float uTintOn;\nuniform float uMeanLum;\n" + shader.fragmentShader.replace("#include <map_fragment>", HAIR_FRAG);
    };
    mat.customProgramCacheKey = () => "evolv-hair";
    this.hairUniforms = uniforms;
  }

  /** Bring the source A-pose arms down to a relaxed stance, then record idle bones. */
  private pose(root: THREE.Object3D) {
    const find = (suffix: string) => {
      let hit: THREE.Object3D | null = null;
      root.traverse((o) => {
        if (!hit && (o as THREE.Bone).isBone && o.name.replace(/[^a-z0-9]/gi, "").toLowerCase().endsWith(suffix.toLowerCase())) hit = o;
      });
      return hit as THREE.Object3D | null;
    };
    const aim = (b: THREE.Object3D | null, child: THREE.Object3D | null, target: THREE.Vector3) => {
      if (!b || !child || !b.parent) return;
      const p = b.getWorldPosition(new THREE.Vector3());
      const c = child.getWorldPosition(new THREE.Vector3());
      const dq = new THREE.Quaternion().setFromUnitVectors(c.sub(p).normalize(), target.clone().normalize());
      const wq = b.getWorldQuaternion(new THREE.Quaternion());
      const pq = b.parent.getWorldQuaternion(new THREE.Quaternion()).invert();
      b.quaternion.copy(pq.multiply(dq.multiply(wq)));
      root.updateMatrixWorld(true);
    };
    aim(find("LUpperArm"), find("LForearm"), new THREE.Vector3(0.17, -1, -0.02));
    aim(find("RUpperArm"), find("RForearm"), new THREE.Vector3(-0.17, -1, -0.02));
    aim(find("LForearm"), find("LHand"), new THREE.Vector3(0.08, -1, 0.2));
    aim(find("RForearm"), find("RHand"), new THREE.Vector3(-0.08, -1, 0.2));

    this.head = find("Head");
    this.idle = [];
    for (const name of ["Spine", "Spine2", "Neck", "Head", "LUpperArm", "RUpperArm"]) {
      const bone = find(name);
      if (!bone) continue;
      const inv = bone.getWorldQuaternion(new THREE.Quaternion()).invert();
      this.idle.push({
        bone,
        rest: bone.quaternion.clone(),
        ax: new THREE.Vector3(1, 0, 0).applyQuaternion(inv),
        ay: new THREE.Vector3(0, 1, 0).applyQuaternion(inv),
        az: new THREE.Vector3(0, 0, 1).applyQuaternion(inv),
      });
    }
  }

  private applyIdle(t: number) {
    const q = new THREE.Quaternion();
    for (const i of this.idle) {
      const n = i.bone.name.replace(/[^a-z0-9]/gi, "").toLowerCase();
      let x = 0;
      let y = 0;
      let z = 0;
      if (n.endsWith("spine2")) x = Math.sin(t * 1.5) * 0.014; // breathing
      else if (n.endsWith("spine")) z = Math.sin(t * 0.45) * 0.012; // weight shift
      else if (n.endsWith("neck")) y = Math.sin(t * 0.31) * 0.03;
      else if (n.endsWith("head")) {
        y = Math.sin(t * 0.37 + 1) * 0.05;
        x = Math.sin(t * 0.53) * 0.018;
      } else if (n.endsWith("lupperarm")) z = Math.sin(t * 1.5 + 0.4) * 0.012;
      else if (n.endsWith("rupperarm")) z = -Math.sin(t * 1.5 + 0.4) * 0.012;
      i.bone.quaternion.copy(i.rest);
      if (x) i.bone.quaternion.multiply(q.setFromAxisAngle(i.ax, x));
      if (y) i.bone.quaternion.multiply(q.setFromAxisAngle(i.ay, y));
      if (z) i.bone.quaternion.multiply(q.setFromAxisAngle(i.az, z));
    }
  }

  /** Compute camera targets for the current view and aspect. */
  private frame(snap: boolean) {
    const aspect = this.camera.aspect || 1;
    if (this.view === "face" && this.head) {
      const hp = this.head.getWorldPosition(new THREE.Vector3());
      this.camera.fov = 20;
      const dist = aspect < 0.9 ? 1.25 : 1.05;
      this.camLookTarget.set(hp.x, hp.y + 0.04, hp.z);
      this.camPosTarget.set(hp.x + 0.18, hp.y + 0.07, hp.z + dist);
    } else {
      this.camera.fov = 24;
      const h = this.height * 1.14;
      const vFov = THREE.MathUtils.degToRad(this.camera.fov);
      let dist = h / 2 / Math.tan(vFov / 2);
      const hFov = 2 * Math.atan(Math.tan(vFov / 2) * aspect);
      dist = Math.max(dist, 0.9 / Math.tan(hFov / 2));
      this.camLookTarget.set(0, this.height * 0.5, 0);
      this.camPosTarget.set(dist * 0.18, this.height * 0.56, dist);
    }
    this.camera.updateProjectionMatrix();
    if (snap) {
      this.camPos.copy(this.camPosTarget);
      this.camLook.copy(this.camLookTarget);
    }
  }

  private resize() {
    const w = this.host.clientWidth || 1;
    const h = this.host.clientHeight || 1;
    this.renderer.setSize(w, h, false);
    this.renderer.domElement.style.width = "100%";
    this.renderer.domElement.style.height = "100%";
    this.camera.aspect = w / h;
    this.frame(true);
    this.renderOnce();
  }

  private bindPointer() {
    const el = this.renderer.domElement;
    el.addEventListener("pointerdown", (e) => {
      this.drag = { id: e.pointerId, x: e.clientX, yaw: this.yawTarget };
      el.setPointerCapture(e.pointerId);
    });
    el.addEventListener("pointermove", (e) => {
      if (!this.drag || e.pointerId !== this.drag.id) return;
      const deg = THREE.MathUtils.radToDeg(this.drag.yaw + (e.clientX - this.drag.x) * 0.012);
      const wrapped = ((((deg + 180) % 360) + 360) % 360) - 180;
      this.yawTarget = THREE.MathUtils.degToRad(wrapped);
      if (Math.abs(wrapped - THREE.MathUtils.radToDeg(this.drag.yaw)) > 0.5) this.opts.onYaw?.(Math.round(wrapped));
    });
    const end = (e: PointerEvent) => {
      if (this.drag?.id === e.pointerId) this.drag = null;
    };
    el.addEventListener("pointerup", end);
    el.addEventListener("pointercancel", end);
  }

  private renderOnce() {
    this.renderer.render(this.scene, this.camera);
  }

  private loop = () => {
    this.raf = requestAnimationFrame(this.loop);
    if (!this.visible || document.hidden) return;
    const dt = Math.min(this.clock.getDelta(), 0.05);
    const k = this.opts.reducedMotion ? 1 : 1 - Math.exp(-dt * 6);
    // shortest-path yaw interpolation
    let d = this.yawTarget - this.yaw;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    this.yaw += d * (this.opts.reducedMotion ? 1 : 1 - Math.exp(-dt * 10));
    this.turntable.rotation.y = this.yaw;
    this.camPos.lerp(this.camPosTarget, k);
    this.camLook.lerp(this.camLookTarget, k);
    this.camera.position.copy(this.camPos);
    this.camera.lookAt(this.camLook);
    if (!this.opts.reducedMotion && this.model) this.applyIdle(this.clock.elapsedTime);
    this.renderOnce();
  };
}

function radialTexture() {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d")!;
  const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grd.addColorStop(0, "rgba(0,0,0,0.75)");
  grd.addColorStop(0.55, "rgba(0,0,0,0.3)");
  grd.addColorStop(1, "rgba(0,0,0,0)");
  g.fillStyle = grd;
  g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function disposeTree(root: THREE.Object3D) {
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    m.geometry?.dispose();
    const mats = (Array.isArray(m.material) ? m.material : [m.material]) as THREE.MeshStandardMaterial[];
    for (const mat of mats) {
      for (const k of ["map", "normalMap", "roughnessMap", "alphaMap"] as const) mat[k]?.dispose();
      mat.dispose();
    }
  });
}
