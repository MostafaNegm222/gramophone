import * as THREE from 'three';
import * as TEX from './textures';
import type { Track } from './textures';

export type ControlCmd = 'start' | 'pause' | 'stop' | 'next' | 'prev';

export interface SceneOptions {
  container: HTMLElement;
  getLevels: () => Uint8Array | null;
  onSelect: (trackId: string) => void;
  onControl: (cmd: ControlCmd) => void;
}

interface Tween {
  elapsed: number;
  duration: number;
  fn: (k: number) => void;
  ease: (x: number) => number;
  resolve: () => void;
}

const easeOutCubic = (x: number) => 1 - Math.pow(1 - x, 3);
const easeInOutCubic = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
const easeOutBack = (x: number) => {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
};
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

// room
const TABLE_H = 0.78;
const WALL_Z = -2.35;
const GRAMO_POS = new THREE.Vector3(-1.15, TABLE_H + 0.02, 0.15);
const PRESENT_POS = new THREE.Vector3(0.18, 1.44, -0.12);  // beside the machine on the library side, back of the front plane

// shelf of sleeves
const SHELF_Y = 1.3;            // top surface of the plank
const SHELF_X0 = 0.66;          // centre of the first spine
const SPINE_T = 0.105;          // sleeve thickness, the face you see
const SPINE_STEP = 0.122;       // packed, with a hair of air between them
const SLEEVE_H = 1.36;
const SLEEVE_D = 1.0;
const SHELF_SPAN = 1.55;   // fixed board, twelve sleeves deep
const MAX_ON_SHELF = 12;
const COVER_SIZE = 1.36;        // a 12 inch sleeve: 31.5 cm against a 45 cm cabinet

// machine
const PLATTER_TOP = 0.86;
const HORN_TILT = -0.5;

export class GramophoneScene {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private clock = new THREE.Clock();
  private raf = 0;
  private opts: SceneOptions;

  private root = new THREE.Group();
  private gramophone = new THREE.Group();
  private platter = new THREE.Group();
  private horn = new THREE.Group();
  private waveGroup = new THREE.Group();
  private waveRings: THREE.Mesh[] = [];
  private toneArm!: THREE.Group;
  private crank!: THREE.Group;
  private hornGlow!: THREE.PointLight;

  private coverGroup = new THREE.Group();
  private flap = new THREE.Group();
  private flapArt!: THREE.Mesh;
  private flapPanel!: THREE.Mesh;
  private sleeveArt!: THREE.Mesh;
  private sleeveBoard!: THREE.Mesh;
  private discGroup = new THREE.Group();
  private discSpin = new THREE.Group();
  private discFace!: THREE.Mesh;

  private shelfCovers: THREE.Group[] = [];
  private shelfDecor: THREE.Mesh[] = [];
  private shelfCoverHit: THREE.Mesh[] = [];
  private shelfHitPlane!: THREE.Mesh;

  private buttons: { mesh: THREE.Mesh; label: string; cmd: ControlCmd }[] = [];
  private interactive: THREE.Object3D[] = [];
  private hovered: THREE.Object3D | null = null;

  private tweens: Tween[] = [];
  private tracks: Track[] = [];
  private activeId: string | null = null;
  private scrollOffset = 0;
  private spinning = false;
  private playing = false;
  private discSeated = false;
  private waveEnergy = 0;
  private pointerNDC = new THREE.Vector2(-10, -10);
  private camTarget = new THREE.Vector3(0.9, 1.6, 0);
  private camDir = new THREE.Vector3(0, 0.26, 1).normalize();
  private raycaster = new THREE.Raycaster();
  private disposed = false;
  private transitionToken = 0;
  private frozen = false;
  private portrait: boolean | null = null;

  constructor(opts: SceneOptions) {
    this.opts = opts;
    const w = opts.container.clientWidth || 800;
    const h = opts.container.clientHeight || 600;

    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(w, h);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.shadowMap.needsUpdate = true;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;
    opts.container.appendChild(this.renderer.domElement);

    this.camera = new THREE.PerspectiveCamera(38, w / h, 0.1, 200);
    this.scene.background = TEX.backgroundTexture();
    this.scene.fog = new THREE.Fog('#0a0806', 22, 46);

    this.scene.add(this.root);
    this.buildEnvironment();
    this.buildLights();
    this.buildRoom();
    this.buildGramophone();
    this.buildCover();
    this.buildWaveVisuals();

    this.root.add(this.gramophone, this.coverGroup, this.discGroup);
    // the record and its open sleeve belong in front of the whole row
    this.coverGroup.renderOrder = 10;
    this.discGroup.renderOrder = 20;
    this.coverGroup.traverse((o) => { o.renderOrder = 10; });
    this.discGroup.traverse((o) => { o.renderOrder = 20; });
    this.discGroup.visible = false;
    this.coverGroup.visible = false;

    this.frameScene();
    this.bindEvents();
    this.loop();
  }

  // ---------- room ----------

  private buildEnvironment() {
    const envScene = new THREE.Scene();
    const c = document.createElement('canvas');
    c.width = 64;
    c.height = 256;
    const ctx = c.getContext('2d')!;
    const g = ctx.createLinearGradient(0, 0, 0, 256);
    g.addColorStop(0, '#4a3520');
    g.addColorStop(0.45, '#1d1610');
    g.addColorStop(0.72, '#0a0806');
    g.addColorStop(1, '#000000');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 256);
    const envTex = new THREE.CanvasTexture(c);
    envTex.mapping = THREE.EquirectangularReflectionMapping;
    envScene.add(new THREE.Mesh(
      new THREE.SphereGeometry(12, 32, 16),
      new THREE.MeshBasicMaterial({ map: envTex, side: THREE.BackSide })
    ));
    const warm = new THREE.Mesh(new THREE.PlaneGeometry(6, 4), new THREE.MeshBasicMaterial({ color: 0xffd9a0 }));
    warm.position.set(4, 6, 5);
    warm.lookAt(0, 0, 0);
    envScene.add(warm);
    const cool = new THREE.Mesh(new THREE.PlaneGeometry(4, 6), new THREE.MeshBasicMaterial({ color: 0x3b5b8a }));
    cool.position.set(-6, 3, -3);
    cool.lookAt(0, 0, 0);
    envScene.add(cool);

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(envScene, 0.04).texture;
    this.scene.environmentIntensity = 1.1;
    pmrem.dispose();
  }

  private buildLights() {
    this.scene.add(new THREE.HemisphereLight(0x8a6a48, 0x0a0806, 0.55));

    const key = new THREE.SpotLight(0xffd7a3, 200, 30, Math.PI / 4.4, 0.6, 1.35);
    key.position.set(2.2, 8.4, 5.6);
    key.target.position.set(0.2, 1.1, 0);
    key.castShadow = true;
    key.shadow.mapSize.set(512, 512);
    key.shadow.bias = -0.0009;
    key.shadow.normalBias = 0.02;
    this.scene.add(key, key.target);

    const wallWash = new THREE.SpotLight(0xffcf9a, 90, 18, Math.PI / 3.6, 0.8, 1.6);
    wallWash.position.set(3.0, 5.2, 1.4);
    wallWash.target.position.set(2.6, 2.2, WALL_Z);
    this.scene.add(wallWash, wallWash.target);

    const fill = new THREE.PointLight(0xffc98a, 22, 14, 2);
    fill.position.set(-1.6, 2.4, 3.4);
    this.scene.add(fill);

    this.hornGlow = new THREE.PointLight(0xffb347, 0, 6, 2);
    this.hornGlow.position.set(-0.6, 2.9, 0.2);
    this.scene.add(this.hornGlow);
  }

  private buildRoom() {
    const floor = new THREE.Mesh(
      new THREE.CircleGeometry(18, 48),
      new THREE.MeshStandardMaterial({ map: TEX.floorTexture(), roughness: 0.78, metalness: 0.06 })
    );
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    this.scene.add(floor);

    const wallTex = TEX.wallTexture();
    wallTex.repeat.set(6, 3);
    const wall = new THREE.Mesh(
      new THREE.PlaneGeometry(26, 9),
      new THREE.MeshStandardMaterial({ map: wallTex, roughness: 0.95, metalness: 0 })
    );
    wall.position.set(2.0, 4.2, WALL_Z);
    wall.receiveShadow = true;
    this.scene.add(wall);

    const skirt = new THREE.Mesh(
      new THREE.BoxGeometry(26, 0.22, 0.07),
      new THREE.MeshStandardMaterial({ map: TEX.shelfWoodTexture(), roughness: 0.6, metalness: 0.1 })
    );
    skirt.position.set(2.0, 0.11, WALL_Z + 0.035);
    this.scene.add(skirt);

    // table the gramophone stands on
    const wood = new THREE.MeshStandardMaterial({ map: TEX.woodTexture('#3f2716', '#1d1108'), roughness: 0.62, metalness: 0.1 });
    const top = new THREE.Mesh(new THREE.BoxGeometry(2.9, 0.09, 2.0), wood);
    top.position.set(-1.15, TABLE_H - 0.045, 0.1);
    top.castShadow = true;
    top.receiveShadow = true;
    this.scene.add(top);

    const apron = new THREE.Mesh(new THREE.BoxGeometry(2.7, 0.16, 1.8), wood);
    apron.position.set(-1.15, TABLE_H - 0.17, 0.1);
    this.scene.add(apron);

    for (const [lx, lz] of [[-2.4, 0.85], [-0.1, 0.85], [-2.4, -0.65], [-0.1, -0.65]]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.11, TABLE_H - 0.1, 0.11), wood);
      leg.position.set(lx - 0.0, (TABLE_H - 0.1) / 2, lz);
      leg.castShadow = true;
      this.scene.add(leg);
    }

    this.buildShelf();
  }

  private buildShelf() {
    const wood = new THREE.MeshStandardMaterial({ map: TEX.shelfWoodTexture(), roughness: 0.55, metalness: 0.12 });
    const brass = new THREE.MeshStandardMaterial({ color: 0xc9a227, metalness: 1, roughness: 0.32 });

    this.shelfHitPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(3.4, 2.2),
      new THREE.MeshBasicMaterial({ visible: false })
    );
    this.shelfHitPlane.position.set(SHELF_X0 + 1.2, SHELF_Y + 0.9, WALL_Z + 0.55);
    this.shelfHitPlane.userData['scrollArea'] = true;
    this.scene.add(this.shelfHitPlane);
    this.interactive.push(this.shelfHitPlane);
  }

  // ---------- the machine ----------

  private buildGramophone() {
    this.gramophone.position.copy(GRAMO_POS);

    const mahogany = new THREE.MeshStandardMaterial({ map: TEX.woodTexture('#5a3018', '#2a1408'), roughness: 0.45, metalness: 0.14 });
    const mahoganyDark = new THREE.MeshStandardMaterial({ map: TEX.woodTexture('#42220f', '#1d0e05'), roughness: 0.5, metalness: 0.12 });
    const brass = new THREE.MeshStandardMaterial({ color: 0xc9a227, metalness: 1, roughness: 0.28 });
    const nickel = new THREE.MeshStandardMaterial({ color: 0xcfd4d8, metalness: 1, roughness: 0.24 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x15100a, roughness: 0.7, metalness: 0.2 });

    // ---- stepped plinth ----
    const plinthLow = new THREE.Mesh(new THREE.BoxGeometry(2.24, 0.075, 1.98), mahoganyDark);
    plinthLow.position.y = 0.038;
    plinthLow.castShadow = true;
    plinthLow.receiveShadow = true;
    this.gramophone.add(plinthLow);

    const plinthHigh = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.06, 1.86), mahogany);
    plinthHigh.position.y = 0.105;
    plinthHigh.castShadow = true;
    this.gramophone.add(plinthHigh);

    const moulding = new THREE.Mesh(new THREE.BoxGeometry(2.14, 0.028, 1.9), mahoganyDark);
    moulding.position.y = 0.145;
    this.gramophone.add(moulding);

    // ---- cabinet body ----
    const body = new THREE.Mesh(new THREE.BoxGeometry(1.94, 0.6, 1.7), mahogany);
    body.position.y = 0.46;
    body.castShadow = true;
    body.receiveShadow = true;
    this.gramophone.add(body);

    // corner columns
    for (const [cx, cz] of [[-0.93, 0.81], [0.93, 0.81], [-0.93, -0.81], [0.93, -0.81]]) {
      const col = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.075, 0.58, 14), mahoganyDark);
      col.position.set(cx, 0.46, cz);
      col.castShadow = true;
      this.gramophone.add(col);
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.085, 0.035, 14), brass);
      cap.position.set(cx, 0.745, cz);
      this.gramophone.add(cap);
      const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.085, 0.035, 14), brass);
      foot.position.set(cx, 0.175, cz);
      this.gramophone.add(foot);
    }

    // front panel inlay
    const inlay = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 0.42), new THREE.MeshStandardMaterial({ map: TEX.woodTexture('#6a3a1c', '#301608'), roughness: 0.4, metalness: 0.16 }));
    inlay.position.set(0, 0.46, 0.856);
    this.gramophone.add(inlay);

    // ---- top board with a moulded rim, platter recessed inside ----
    const topBoard = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.05, 1.76), mahogany);
    topBoard.position.y = 0.775;
    topBoard.castShadow = true;
    topBoard.receiveShadow = true;
    this.gramophone.add(topBoard);

    const rimFront = new THREE.Mesh(new THREE.BoxGeometry(2.04, 0.045, 0.06), mahoganyDark);
    rimFront.position.set(0, 0.8, 0.85);
    this.gramophone.add(rimFront);
    const rimBack = rimFront.clone();
    rimBack.position.z = -0.85;
    this.gramophone.add(rimBack);
    for (const rx of [-0.99, 0.99]) {
      const rimSide = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.045, 1.76), mahoganyDark);
      rimSide.position.set(rx, 0.8, 0);
      this.gramophone.add(rimSide);
    }

    // platter sits inside the top
    this.platter.position.set(0, PLATTER_TOP - 0.03, 0);
    const felt = new THREE.MeshStandardMaterial({ map: TEX.feltTexture(), roughness: 1, metalness: 0 });
    const platterBase = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.6, 0.05, 64), felt);
    platterBase.castShadow = true;
    platterBase.receiveShadow = true;
    this.platter.add(platterBase);
    const platterRim = new THREE.Mesh(new THREE.TorusGeometry(0.6, 0.022, 10, 72), nickel);
    platterRim.rotation.x = Math.PI / 2;
    platterRim.position.y = 0.026;
    this.platter.add(platterRim);
    const spindle = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.1, 10), nickel);
    spindle.position.y = 0.075;
    this.platter.add(spindle);
    this.gramophone.add(this.platter);

    // brake lever beside the platter
    const brake = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.012, 0.03), nickel);
    brake.position.set(-0.55, 0.815, 0.62);
    brake.rotation.y = 0.5;
    this.gramophone.add(brake);

    // ---- tone arm with soundbox ----
    this.toneArm = new THREE.Group();
    this.toneArm.position.set(0.62, 0.83, -0.5);
    const armBase = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.095, 0.075, 20), nickel);
    armBase.castShadow = true;
    this.toneArm.add(armBase);
    const armPivot = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.13, 12), nickel);
    armPivot.position.y = 0.08;
    this.toneArm.add(armPivot);

    const armCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0.12, 0),
      new THREE.Vector3(-0.32, 0.13, 0.2),
      new THREE.Vector3(-0.66, 0.12, 0.44),
      new THREE.Vector3(-0.9, 0.09, 0.62),
    ]);
    const armTube = new THREE.Mesh(new THREE.TubeGeometry(armCurve, 26, 0.021, 10, false), nickel);
    armTube.castShadow = true;
    this.toneArm.add(armTube);

    // round soundbox (reproducer) at the end of the arm
    const soundbox = new THREE.Group();
    soundbox.position.set(-0.92, 0.075, 0.64);
    soundbox.rotation.set(0.15, 0.5, 0);
    const sbBody = new THREE.Mesh(new THREE.CylinderGeometry(0.105, 0.105, 0.05, 28), nickel);
    sbBody.castShadow = true;
    soundbox.add(sbBody);
    const sbFace = new THREE.Mesh(
      new THREE.CircleGeometry(0.1, 28),
      new THREE.MeshStandardMaterial({ map: TEX.soundboxTexture(), metalness: 0.9, roughness: 0.35 })
    );
    sbFace.rotation.x = -Math.PI / 2;
    sbFace.position.y = -0.027;
    soundbox.add(sbFace);
    const sbRing = new THREE.Mesh(new THREE.TorusGeometry(0.105, 0.012, 8, 28), brass);
    sbRing.rotation.x = Math.PI / 2;
    soundbox.add(sbRing);
    this.toneArm.add(soundbox);
    this.gramophone.add(this.toneArm);

    // ---- crank on the right side ----
    this.crank = new THREE.Group();
    this.crank.position.set(0.97, 0.42, 0.2);
    const crankShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.3, 10), nickel);
    crankShaft.rotation.z = Math.PI / 2;
    crankShaft.position.x = 0.15;
    this.crank.add(crankShaft);
    const crankElbow = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.24, 0.035), nickel);
    crankElbow.position.set(0.3, 0.1, 0);
    this.crank.add(crankElbow);
    const knob = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.16, 12), mahoganyDark);
    knob.rotation.z = Math.PI / 2;
    knob.position.set(0.3, 0.24, 0);
    knob.castShadow = true;
    this.crank.add(knob);
    this.gramophone.add(this.crank);

    // ---- horn: big ribbed bell on a swan-neck elbow with a support arm ----
    this.horn.position.set(0.05, 0.86, -0.55);
    this.horn.rotation.set(HORN_TILT, -0.12, 0.03);

    const bellPts: THREE.Vector2[] = [];
    const SEG = 34;
    for (let i = 0; i <= SEG; i++) {
      const t = i / SEG;
      const r = 0.075 + 1.02 * Math.pow(t, 2.55);
      bellPts.push(new THREE.Vector2(r, t * 1.62));
    }
    const bellMat = new THREE.MeshStandardMaterial({
      color: 0xd8b25c, metalness: 1, roughness: 0.19, side: THREE.DoubleSide, envMapIntensity: 1.8,
    });
    const bell = new THREE.Mesh(new THREE.LatheGeometry(bellPts, 72), bellMat);
    bell.castShadow = true;
    bell.receiveShadow = true;
    this.horn.add(bell);

    // rolled lip
    const lip = new THREE.Mesh(new THREE.TorusGeometry(1.095, 0.032, 12, 84), bellMat);
    lip.rotation.x = Math.PI / 2;
    lip.position.y = 1.62;
    this.horn.add(lip);

    // raised bands that suggest the pressed segments of a real bell
    for (const by of [0.62, 1.02, 1.36]) {
      const t = by / 1.62;
      const r = 0.075 + 1.02 * Math.pow(t, 2.55);
      const band = new THREE.Mesh(new THREE.TorusGeometry(r + 0.008, 0.011, 8, 64), bellMat);
      band.rotation.x = Math.PI / 2;
      band.position.y = by;
      this.horn.add(band);
    }

    // swan-neck elbow into the cabinet
    const elbowCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.02, 0.06, 0.34),
      new THREE.Vector3(0.0, 0.0, 0.2),
      new THREE.Vector3(-0.01, -0.12, 0.06),
      new THREE.Vector3(0.0, -0.2, -0.02),
    ]);
    const elbow = new THREE.Mesh(new THREE.TubeGeometry(elbowCurve, 26, 0.072, 14, false), nickel);
    elbow.castShadow = true;
    this.horn.add(elbow);

    const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.115, 0.09, 20), brass);
    collar.position.y = 0.045;
    this.horn.add(collar);

    this.gramophone.add(this.horn);

    // support arm from the back of the cabinet to the horn
    const braceCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.02, 0.02, -0.78),
      new THREE.Vector3(0.03, 0.36, -0.86),
      new THREE.Vector3(0.05, 0.74, -0.62),
      new THREE.Vector3(0.06, 0.92, -0.44),
    ]);
    const brace = new THREE.Mesh(new THREE.TubeGeometry(braceCurve, 26, 0.028, 10, false), nickel);
    brace.castShadow = true;
    this.gramophone.add(brace);

    const braceFoot = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 0.05, 16), brass);
    braceFoot.position.set(0.02, 0.03, -0.78);
    this.gramophone.add(braceFoot);

    // nameplate
    const plate = new THREE.Mesh(
      new THREE.PlaneGeometry(0.78, 0.19),
      new THREE.MeshStandardMaterial({ map: TEX.nameplateTexture(), metalness: 0.85, roughness: 0.32 })
    );
    plate.position.set(0, 0.63, 0.858);
    this.gramophone.add(plate);

    // ---- transport plates on the cabinet front ----
    const defs: { label: string; glyph: string; cmd: ControlCmd }[] = [
      { label: 'PREV', glyph: '◀◀', cmd: 'prev' },
      { label: 'START', glyph: '▶', cmd: 'start' },
      { label: 'PAUSE', glyph: '❙❙', cmd: 'pause' },
      { label: 'STOP', glyph: '■', cmd: 'stop' },
      { label: 'NEXT', glyph: '▶▶', cmd: 'next' },
    ];
    defs.forEach((d, i) => {
      const x = -0.76 + i * 0.38;
      const g = new THREE.Group();
      g.position.set(x, 0.29, 0.862);
      const body = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.17, 0.03), dark);
      body.castShadow = true;
      g.add(body);
      const face = new THREE.Mesh(
        new THREE.PlaneGeometry(0.33, 0.155),
        new THREE.MeshStandardMaterial({ map: TEX.buttonTexture(d.label, d.glyph), transparent: true, emissive: 0x000000 })
      );
      face.position.z = 0.016;
      g.add(face);
      body.userData['cmd'] = d.cmd;
      face.userData['cmd'] = d.cmd;
      this.interactive.push(body, face);
      this.gramophone.add(g);
      this.buttons.push({ mesh: face, label: d.label, cmd: d.cmd });
    });
  }

  private buildCover() {
    this.coverGroup.position.copy(PRESENT_POS);
    this.coverGroup.rotation.set(0, -0.22, 0);

    const sleeve = new THREE.Mesh(
      new THREE.BoxGeometry(COVER_SIZE, COVER_SIZE, 0.045),
      new THREE.MeshStandardMaterial({ color: 0xd6c8ab, roughness: 0.92, metalness: 0.02 })
    );
    sleeve.castShadow = true;
    this.sleeveBoard = sleeve;
    this.coverGroup.add(sleeve);

    this.sleeveArt = new THREE.Mesh(
      new THREE.PlaneGeometry(COVER_SIZE - 0.06, COVER_SIZE - 0.06),
      new THREE.MeshStandardMaterial({ roughness: 0.72, metalness: 0.06 })
    );
    this.sleeveArt.position.z = -0.026;
    this.sleeveArt.rotation.y = Math.PI;
    this.coverGroup.add(this.sleeveArt);

    this.flap.position.set(COVER_SIZE / 2, 0, 0.024);
    const flapPanel = new THREE.Mesh(
      new THREE.BoxGeometry(COVER_SIZE, COVER_SIZE, 0.026),
      new THREE.MeshStandardMaterial({ color: 0xd6c8ab, roughness: 0.92, metalness: 0.02 })
    );
    flapPanel.position.x = -COVER_SIZE / 2;
    flapPanel.castShadow = true;
    this.flapPanel = flapPanel;
    this.flap.add(flapPanel);
    this.flapArt = new THREE.Mesh(
      new THREE.PlaneGeometry(COVER_SIZE - 0.06, COVER_SIZE - 0.06),
      new THREE.MeshStandardMaterial({ roughness: 0.7, metalness: 0.06 })
    );
    this.flapArt.position.set(-COVER_SIZE / 2, 0, 0.015);
    this.flap.add(this.flapArt);
    this.coverGroup.add(this.flap);

    const innerShadow = new THREE.Mesh(
      new THREE.PlaneGeometry(COVER_SIZE - 0.04, COVER_SIZE - 0.04),
      new THREE.MeshBasicMaterial({ color: 0x2a1d10, transparent: true, opacity: 0.16 })
    );
    innerShadow.position.z = 0.005;
    this.coverGroup.add(innerShadow);

    const discRadius = 0.66;
    const body = new THREE.Mesh(
      new THREE.CylinderGeometry(discRadius, discRadius, 0.022, 64),
      new THREE.MeshStandardMaterial({ color: 0x0c0c0e, roughness: 0.3, metalness: 0.4 })
    );
    body.castShadow = true;
    this.discFace = new THREE.Mesh(
      new THREE.CircleGeometry(discRadius, 64),
      new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.26, metalness: 0.42 })
    );
    this.discFace.rotation.x = -Math.PI / 2;
    this.discFace.position.y = 0.013;
    this.discSpin.add(body, this.discFace);
    this.discGroup.add(this.discSpin);
  }

  private buildWaveVisuals() {
    this.waveGroup.position.set(0, 1.66, 0);
    for (let i = 0; i < 4; i++) {
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(1.0, 0.009, 8, 80),
        new THREE.MeshBasicMaterial({
          color: 0xffe0b0, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false,
        })
      );
      ring.rotation.x = Math.PI / 2;
      ring.userData['phase'] = i / 4;
      this.waveGroup.add(ring);
      this.waveRings.push(ring);
    }
    this.waveGroup.visible = false;
    this.horn.add(this.waveGroup);
  }

  // ---------- shelf covers ----------

  private rebuildShelf() {
    for (const c of this.shelfCovers) {
      this.scene.remove(c);
      c.traverse((o) => {
        const m = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
        if (!m) return;
        for (const mm of Array.isArray(m) ? m : [m]) {
          (mm as THREE.MeshStandardMaterial).map?.dispose();
          mm.dispose();
        }
      });
    }
    this.interactive = this.interactive.filter((o) => !this.shelfCoverHit.includes(o as THREE.Mesh));
    for (const d of this.shelfDecor) {
      this.scene.remove(d);
      d.geometry.dispose();
      (d.material as THREE.Material).dispose();
    }
    this.shelfDecor = [];
    this.shelfCovers = [];
    this.shelfCoverHit = [];

    const visible = this.tracks.slice(this.scrollOffset, this.scrollOffset + MAX_ON_SHELF);
    visible.forEach((track, i) => {
      const g = new THREE.Group();
      const x = SHELF_X0 + i * SPINE_STEP;
      g.position.set(x, SHELF_Y + SLEEVE_H / 2, WALL_Z + 0.06 + SLEEVE_D / 2);
      g.rotation.set(0, 0, 0);

      // the sleeve standing on its bottom edge, only the spine facing the room
      const spineMat = new THREE.MeshStandardMaterial({
        map: TEX.spineTexture(track, i), roughness: 0.82, metalness: 0.04,
      });
      const paperMat = new THREE.MeshStandardMaterial({ color: 0x9c8a70, roughness: 0.96, metalness: 0 });
      // cardboard edge, not a block of pages
      const edgeMat = new THREE.MeshStandardMaterial({ color: 0x8a7a60, roughness: 0.97, metalness: 0 });
      const sleeve = new THREE.Mesh(
        new THREE.BoxGeometry(SPINE_T, SLEEVE_H, SLEEVE_D),
        [paperMat, paperMat, edgeMat, edgeMat, spineMat, paperMat]
      );
      sleeve.castShadow = true;
      sleeve.receiveShadow = true;
      // a few millimetres of difference between sleeves, like a real row
      sleeve.scale.y = 1 + ((i * 7) % 5) * 0.004;
      sleeve.scale.x = 1 + ((i * 3) % 3) * 0.02;
      g.add(sleeve);

      g.userData['trackId'] = track.id;
      g.userData['slot'] = i;
      sleeve.userData['trackId'] = track.id;
      this.scene.add(g);
      this.shelfCovers.push(g);
      this.shelfCoverHit.push(sleeve);
      this.interactive.push(sleeve);
    });

    const n = Math.max(visible.length, 1);
    this.buildPlank();

    const bookend = new THREE.Mesh(
      new THREE.BoxGeometry(0.03, 0.34, SLEEVE_D * 0.55),
      new THREE.MeshStandardMaterial({ color: 0xc9a227, metalness: 1, roughness: 0.36 })
    );
    bookend.position.set(SHELF_X0 + (n - 1) * SPINE_STEP + SPINE_T / 2 + 0.03, SHELF_Y + 0.17, WALL_Z + 0.06 + SLEEVE_D * 0.72);
    bookend.castShadow = true;
    this.scene.add(bookend);
    this.shelfDecor.push(bookend);
  }

  /** A plank sized to the row it carries: records packed from the left, a little air at each end. */
  private buildPlank() {
    const span = SHELF_SPAN;
    const left = SHELF_X0 - 0.16;
    const cx = left + span / 2;
    const wood = new THREE.MeshStandardMaterial({ map: TEX.shelfWoodTexture(), roughness: 0.55, metalness: 0.12 });
    const brass = new THREE.MeshStandardMaterial({ color: 0xc9a227, metalness: 1, roughness: 0.32 });

    const plank = new THREE.Mesh(new THREE.BoxGeometry(span, 0.075, SLEEVE_D + 0.1), wood);
    plank.position.set(cx, SHELF_Y - 0.038, WALL_Z + 0.06 + (SLEEVE_D + 0.1) / 2);
    plank.castShadow = true;
    plank.receiveShadow = true;
    this.scene.add(plank);
    this.shelfDecor.push(plank);

    const rail = new THREE.Mesh(new THREE.BoxGeometry(span, 0.12, 0.04), wood);
    rail.position.set(cx, SHELF_Y + 0.06, WALL_Z + 0.04);
    this.scene.add(rail);
    this.shelfDecor.push(rail);

    for (const bx of [left + 0.03, left + span - 0.03]) {
      const upright = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.3, 0.045), brass);
      upright.position.set(bx, SHELF_Y + 0.15, WALL_Z + 0.05);
      this.scene.add(upright);
      this.shelfDecor.push(upright);
      const foot = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.045, 0.26), brass);
      foot.position.set(bx, SHELF_Y - 0.1, WALL_Z + 0.17);
      this.scene.add(foot);
      this.shelfDecor.push(foot);
    }
  }

  private shelfSlotWorld(trackId: string): THREE.Vector3 {
    const g = this.shelfCovers.find((c) => c.userData['trackId'] === trackId);
    const v = new THREE.Vector3();
    if (g) g.getWorldPosition(v);
    else v.set(SHELF_X0, SHELF_Y + SLEEVE_H / 2, WALL_Z + 0.06 + SLEEVE_D / 2);
    return v;
  }

  private hideShelfCover(trackId: string, hidden: boolean) {
    const g = this.shelfCovers.find((c) => c.userData['trackId'] === trackId);
    if (g) g.visible = !hidden;
  }

  // ---------- public API ----------

  setTracks(tracks: Track[], activeId: string | null) {
    const changed =
      tracks.length !== this.tracks.length ||
      tracks.some((t, i) => t.id !== this.tracks[i]?.id || t.title !== this.tracks[i]?.title);
    this.tracks = tracks;
    this.activeId = activeId;
    if (changed) {
      this.scrollOffset = Math.min(this.scrollOffset, Math.max(0, tracks.length - MAX_ON_SHELF));
      this.rebuildShelf();
    }
  }

  setActive(id: string | null) {
    this.activeId = id;
    for (const c of this.shelfCovers) {
      const on = c.userData['trackId'] === id;
      c.scale.setScalar(on ? 1.03 : 1);
    }
  }

  scrollShelf(delta: number) {
    const max = Math.max(0, this.tracks.length - MAX_ON_SHELF);
    const next = Math.max(0, Math.min(max, this.scrollOffset + Math.sign(delta)));
    if (next === this.scrollOffset) return;
    this.scrollOffset = next;
    this.rebuildShelf();
    this.setActive(this.activeId);
  }

  setSpinning(on: boolean) { this.spinning = on; }

  setPlaying(on: boolean) {
    this.playing = on;
    if (on) this.waveGroup.visible = true;
  }

  private setCoverArt(track: Track, hue: number) {
    const art = TEX.coverArtTexture(track, hue);
    const flapMat = this.flapArt.material as THREE.MeshStandardMaterial;
    flapMat.map?.dispose();
    flapMat.map = art;
    flapMat.needsUpdate = true;
    // the outer face of the sleeve carries the same printed art, so no bare board shows while it opens
    const panelMat = this.flapPanel.material as THREE.MeshStandardMaterial;
    panelMat.map = art;
    panelMat.needsUpdate = true;

    // the board is tinted to the record's own colour, so the inside is the same paper as the outside
    const boardMat = this.sleeveBoard.material as THREE.MeshStandardMaterial;
    boardMat.color.setHSL((((hue % 360) + 360) % 360) / 360, 0.42, 0.2);
    boardMat.needsUpdate = true;
    const panelTint = this.flapPanel.material as THREE.MeshStandardMaterial;
    panelTint.color.setHSL((((hue % 360) + 360) % 360) / 360, 0.42, 0.2);

    const sleeveMat = this.sleeveArt.material as THREE.MeshStandardMaterial;
    sleeveMat.map?.dispose();
    sleeveMat.map = TEX.coverArtTexture(track, (hue + 20) % 360);
    sleeveMat.needsUpdate = true;

    const faceMat = this.discFace.material as THREE.MeshStandardMaterial;
    faceMat.map?.dispose();
    faceMat.map = TEX.discFaceTexture(track);
    faceMat.needsUpdate = true;
  }

  private animate(duration: number, ease: (x: number) => number, fn: (k: number) => void): Promise<void> {
    return new Promise((resolve) => {
      this.tweens.push({ elapsed: 0, duration, ease, fn, resolve });
    });
  }

  private platterWorld(): THREE.Vector3 {
    const v = new THREE.Vector3();
    this.platter.getWorldPosition(v);
    return v;
  }

  private shelfPose(track: Track) {
    const p = this.shelfSlotWorld(track.id);
    return { pos: p, rot: new THREE.Euler(0, 0, 0) };
  }

  /** Take the sleeve off the wall, open it, drop the record onto the platter, hang it back. */
  async presentTrack(track: Track): Promise<void> {
    const token = ++this.transitionToken;
    this.setCoverArt(track, (track.title.length * 37) % 360);
    const shelf = this.shelfPose(track);
    this.hideShelfCover(track.id, true);
    // it lifts off its slot and opens directly in front of the library
    const present = shelf.pos.clone().add(new THREE.Vector3(0, 0.16, 0.88));

    this.coverGroup.visible = true;
    this.coverGroup.position.copy(shelf.pos);
    this.coverGroup.rotation.copy(shelf.rot);
    this.coverGroup.scale.setScalar(1);
    this.flap.rotation.y = 0;
    // the record must not be seen until the sleeve is actually open
    this.discGroup.visible = false;
    this.discGroup.position.copy(shelf.pos).add(new THREE.Vector3(0, 0, 0.06));
    this.discGroup.rotation.set(0, 0, 0);
    this.discSpin.rotation.set(0, 0, 0);

    // fly off the wall to the front
    const from = shelf.pos.clone();
    const fromRot = shelf.rot.clone();
    const toRot = new THREE.Euler(0, -0.2, 0);
    await this.animate(460, easeInOutCubic, (k) => {
      this.coverGroup.position.lerpVectors(from, present, k);
      this.coverGroup.position.z += Math.sin(k * Math.PI) * 0.2;
      this.coverGroup.rotation.set(
        lerp(fromRot.x, toRot.x, k), lerp(fromRot.y, toRot.y, k), lerp(fromRot.z, toRot.z, k)
      );
      this.discGroup.position.copy(this.coverGroup.position).add(new THREE.Vector3(0, 0, 0.06));
      this.discGroup.rotation.copy(this.coverGroup.rotation);
    });
    if (token !== this.transitionToken) return;

    // hinge the front cover open
    await this.animate(340, easeInOutCubic, (k) => {
      this.flap.rotation.y = 2.5 * k;
    });
    if (token !== this.transitionToken) return;

    // now it shows, sitting in the open sleeve, and slides clear of it
    const sleevePos = this.coverGroup.position.clone().add(new THREE.Vector3(0, 0, 0.06));
    const outPos = sleevePos.clone().add(new THREE.Vector3(0, 0.04, 0.66));
    this.discGroup.position.copy(sleevePos);
    this.discGroup.visible = true;
    await this.animate(260, easeOutCubic, (k) => {
      this.discGroup.position.lerpVectors(sleevePos, outPos, k);
    });
    if (token !== this.transitionToken) return;

    // the cover has done its job: close it and put it back in its own place in the row
    await this.animate(240, easeInOutCubic, (k) => {
      this.flap.rotation.y = lerp(2.5, 0, k);
    });
    if (token !== this.transitionToken) return;

    const back = this.coverGroup.position.clone();
    await this.animate(380, easeInOutCubic, (k) => {
      this.coverGroup.position.lerpVectors(back, shelf.pos, k);
      this.coverGroup.position.z += Math.sin(k * Math.PI) * 0.3;
      this.coverGroup.rotation.set(
        lerp(toRot.x, shelf.rot.x, k), lerp(toRot.y, shelf.rot.y, k), lerp(toRot.z, shelf.rot.z, k)
      );
    });
    if (token !== this.transitionToken) return;
    this.coverGroup.visible = false;
    this.hideShelfCover(track.id, false);

    // carry it to the platter
    const platterPos = this.platterWorld().add(new THREE.Vector3(0, 0.055, 0));
    // a single continuous descent: every control point is lower than the one before it,
    // so the record never hovers level with the shelf out in the open
    const curve = new THREE.CatmullRomCurve3([
      outPos,
      outPos.clone().add(new THREE.Vector3(-0.2, -0.34, -0.06)),
      platterPos.clone().add(new THREE.Vector3(0.16, 0.44, 0.14)),
      platterPos,
    ]);
    const tmp = new THREE.Vector3();
    await this.animate(620, easeInOutCubic, (k) => {
      curve.getPoint(k, tmp);
      this.discGroup.position.copy(tmp);
      this.discGroup.rotation.x = lerp(Math.PI / 2, 0, Math.min(1, k * 1.3));
      this.discGroup.rotation.y = lerp(-0.2, 0, k);
    });
    this.discGroup.rotation.set(0, 0, 0);
    this.discGroup.position.copy(platterPos);
    this.discSeated = true;
    if (token !== this.transitionToken) return;

  }

  /** Send the record back into its sleeve, then hang the sleeve on the wall again. */
  async ejectTrack(): Promise<void> {
    const token = ++this.transitionToken;
    if (!this.discSeated) return;
    this.spinning = false;

    const track = this.tracks.find((t) => t.id === this.activeId);
    const shelf = track ? this.shelfPose(track) : { pos: new THREE.Vector3(SHELF_X0, SHELF_Y + 0.6, WALL_Z + 0.3), rot: new THREE.Euler(0, 0, 0) };
    if (track) this.hideShelfCover(track.id, true);

    this.coverGroup.visible = true;
    this.coverGroup.position.copy(shelf.pos);
    this.coverGroup.rotation.copy(shelf.rot);
    this.flap.rotation.y = 0;

    const fromRot = shelf.rot.clone();
    const toRot = new THREE.Euler(0, -0.2, 0);
    const from = shelf.pos.clone();
    const present = shelf.pos.clone().add(new THREE.Vector3(0, 0.16, 0.88));
    await this.animate(450, easeInOutCubic, (k) => {
      this.coverGroup.position.lerpVectors(from, present, k);
      this.coverGroup.position.z += Math.sin(k * Math.PI) * 0.2;
      this.coverGroup.rotation.set(
        lerp(fromRot.x, toRot.x, k), lerp(fromRot.y, toRot.y, k), lerp(fromRot.z, toRot.z, k)
      );
    });
    if (token !== this.transitionToken) return;

    await this.animate(300, easeInOutCubic, (k) => {
      this.flap.rotation.y = 2.5 * k;
    });
    if (token !== this.transitionToken) return;

    // lift the record off the platter and fly it into the sleeve
    const start = this.discGroup.position.clone();
    const sleevePos = this.coverGroup.position.clone().add(new THREE.Vector3(0, 0, 0.1));
    const curve = new THREE.CatmullRomCurve3([
      start,
      start.clone().add(new THREE.Vector3(0, 1.1, 0.15)),
      sleevePos.clone().add(new THREE.Vector3(0, 0.5, 0.6)),
      sleevePos.clone().add(new THREE.Vector3(0, 0, 0.55)),
    ]);
    const tmp = new THREE.Vector3();
    await this.animate(560, easeInOutCubic, (k) => {
      curve.getPoint(k, tmp);
      this.discGroup.position.copy(tmp);
      this.discGroup.rotation.x = lerp(0, Math.PI / 2, Math.min(1, k * 1.3));
      this.discGroup.rotation.y = lerp(0, -0.2, k);
    });
    if (token !== this.transitionToken) return;

    await this.animate(220, easeInOutCubic, (k) => {
      this.discGroup.position.lerpVectors(sleevePos.clone().add(new THREE.Vector3(0, 0.04, 0.66)), sleevePos, k);
    });
    if (token !== this.transitionToken) return;
    this.discGroup.visible = false;

    await this.animate(260, easeInOutCubic, (k) => {
      this.flap.rotation.y = lerp(2.5, 0, k);
    });
    if (token !== this.transitionToken) return;

    const back = this.coverGroup.position.clone();
    await this.animate(420, easeInOutCubic, (k) => {
      this.coverGroup.position.lerpVectors(back, shelf.pos, k);
      this.coverGroup.position.z += Math.sin(k * Math.PI) * 0.3;
      this.coverGroup.rotation.set(
        lerp(toRot.x, shelf.rot.x, k), lerp(toRot.y, shelf.rot.y, k), lerp(toRot.z, shelf.rot.z, k)
      );
    });
    this.coverGroup.visible = false;
    this.discGroup.visible = false;
    this.discSeated = false;
    if (track) this.hideShelfCover(track.id, false);
  }

  resetDisc() {
    this.transitionToken++;
    this.tweens = [];
    this.discSeated = false;
    this.discGroup.visible = false;
    this.coverGroup.visible = false;
    this.spinning = false;
    this.playing = false;
    this.waveGroup.visible = false;
  }

  // ---------- interaction ----------

  private bindEvents() {
    const dom = this.renderer.domElement;
    dom.addEventListener('pointermove', this.onPointerMove);
    dom.addEventListener('pointerdown', this.onPointerDown);
    dom.addEventListener('pointerleave', this.onPointerLeave);
    dom.addEventListener('wheel', this.onWheel, { passive: false });
    window.addEventListener('resize', this.onResize);
  }

  private onResize = () => {
    const w = this.opts.container.clientWidth;
    const h = this.opts.container.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.portrait = null;
    this.frameScene();
  };

  private onWheel = (e: WheelEvent) => {
    this.raycaster.setFromCamera(this.pointerNDC, this.camera);
    const hit = this.raycaster.intersectObject(this.shelfHitPlane, false);
    if (!hit.length) return;
    e.preventDefault();
    this.scrollShelf(e.deltaY);
  };

  private updatePointer(e: PointerEvent) {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointerNDC.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    this.pointerNDC.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
  }

  private onPointerMove = (e: PointerEvent) => {
    this.updatePointer(e);
    this.raycaster.setFromCamera(this.pointerNDC, this.camera);
    const hits = this.raycaster.intersectObjects(this.interactive, false);
    const obj = hits.find((h) => !h.object.userData['scrollArea'])?.object ?? null;
    if (obj !== this.hovered) {
      if (this.hovered) this.setHover(this.hovered, false);
      this.hovered = obj;
      if (obj) this.setHover(obj, true);
      this.renderer.domElement.style.cursor = obj ? 'pointer' : 'default';
    }
  };

  private onPointerLeave = () => {
    this.pointerNDC.set(-10, -10);
    if (this.hovered) this.setHover(this.hovered, false);
    this.hovered = null;
    this.renderer.domElement.style.cursor = 'default';
  };

  private setHover(obj: THREE.Object3D, on: boolean) {
    const mat = (obj as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
    if (mat && 'emissive' in mat && mat.emissive) {
      mat.emissive = new THREE.Color(on ? 0xffb347 : 0x000000);
      mat.emissiveIntensity = on ? 0.4 : 1;
    }
    const parent = obj.parent;
    if (parent && parent.userData['trackId']) parent.position.z = (on ? 0.06 : 0) + WALL_Z + 0.26;
  }

  private onPointerDown = (e: PointerEvent) => {
    this.updatePointer(e);
    this.raycaster.setFromCamera(this.pointerNDC, this.camera);
    const hits = this.raycaster.intersectObjects(this.interactive, false);
    const hit = hits.find((h) => h.object.userData['trackId'] || h.object.userData['cmd'])?.object;
    if (!hit) return;
    if (hit.userData['trackId']) {
      this.opts.onSelect(hit.userData['trackId'] as string);
      return;
    }
    if (hit.userData['cmd']) {
      this.opts.onControl(hit.userData['cmd'] as ControlCmd);
      const face = hit as THREE.Mesh;
      face.scale.setScalar(0.94);
      setTimeout(() => face.scale.setScalar(1), 120);
    }
  };

  // ---------- framing ----------

  private frameScene() {
    const aspect = this.camera.aspect;
    const portrait = aspect < 0.92;
    this.applyLayout(portrait);

    const vFov = (this.camera.fov * Math.PI) / 180;
    const halfH = portrait ? 1.95 : 2.35;
    const halfW = portrait ? 2.25 : 3.95;
    const distV = halfH / Math.tan(vFov / 2);
    const distH = halfW / (Math.tan(vFov / 2) * aspect);
    const dist = Math.max(distV, distH) * 1.04;
    this.camera.position.copy(this.camTarget).addScaledVector(this.camDir, dist);
    this.camera.lookAt(this.camTarget);
    this.camera.updateProjectionMatrix();
  }

  private applyLayout(portrait: boolean) {
    if (portrait === this.portrait) return;
    this.portrait = portrait;
    if (portrait) {
      this.gramophone.position.set(-0.85, TABLE_H + 0.02, 0.55);
      this.camTarget.set(-0.05, 1.5, 0);
      this.camDir.set(0, 0.24, 1).normalize();
    } else {
      this.gramophone.position.copy(GRAMO_POS);
      this.camTarget.set(0.35, 1.52, 0);
      this.camDir.set(0, 0.26, 1).normalize();
    }
  }

  // ---------- loop ----------

  private loop = () => {
    if (this.disposed) return;
    this.raf = requestAnimationFrame(this.loop);
    const rawDt = this.clock.getDelta();
    const dt = Math.min(rawDt, 0.05);
    const animDt = Math.min(rawDt, 0.6);

    if (!this.frozen) for (let i = this.tweens.length - 1; i >= 0; i--) {
      const tw = this.tweens[i];
      tw.elapsed += animDt * 1000;
      const raw = Math.min(1, tw.elapsed / tw.duration);
      tw.fn(tw.ease(raw));
      if (raw >= 1) {
        this.tweens.splice(i, 1);
        tw.resolve();
      }
    }

    const spinDt = Math.min(rawDt, 0.5);
    if (this.spinning && this.discSeated) {
      this.discSpin.rotation.y += spinDt * 3.45;
      this.crank.rotation.x += spinDt * 2.2;
      this.toneArm.rotation.y = lerp(this.toneArm.rotation.y, -0.1, Math.min(1, dt * 3));
    } else {
      this.toneArm.rotation.y = lerp(this.toneArm.rotation.y, 0.05, Math.min(1, dt * 3));
    }

    const levels = this.opts.getLevels();
    let energy = 0;
    if (levels && levels.length) {
      let sum = 0;
      for (let i = 0; i < levels.length; i++) sum += levels[i];
      energy = sum / (levels.length * 255);
    }
    this.waveEnergy = lerp(this.waveEnergy, this.playing ? energy : 0, Math.min(1, dt * 10));

    const t = performance.now() / 1000;
    if (this.playing) {
      this.waveGroup.visible = true;
      for (const ring of this.waveRings) {
        const phase = (t * 0.5 + (ring.userData['phase'] as number)) % 1;
        ring.scale.setScalar(0.75 + phase * 0.95);
        (ring.material as THREE.MeshBasicMaterial).opacity = (1 - phase) * 0.22 * (0.55 + this.waveEnergy * 2.2);
      }
      this.hornGlow.intensity = 2 + this.waveEnergy * 10;
    } else {
      this.hornGlow.intensity = lerp(this.hornGlow.intensity, 0, Math.min(1, dt * 4));
      if (this.waveEnergy < 0.004) this.waveGroup.visible = false;
    }

    this.renderer.render(this.scene, this.camera);
  };

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    const dom = this.renderer.domElement;
    dom.removeEventListener('pointermove', this.onPointerMove);
    dom.removeEventListener('pointerdown', this.onPointerDown);
    dom.removeEventListener('pointerleave', this.onPointerLeave);
    dom.removeEventListener('wheel', this.onWheel);
    window.removeEventListener('resize', this.onResize);
    this.renderer.dispose();
    dom.remove();
  }

  debugFreeze(on: boolean) { this.frozen = on; }

  debugPoints() {
    const rect = this.renderer.domElement.getBoundingClientRect();
    const project = (obj: THREE.Object3D) => {
      const v = new THREE.Vector3();
      obj.getWorldPosition(v);
      v.project(this.camera);
      return { x: rect.left + (v.x * 0.5 + 0.5) * rect.width, y: rect.top + (-v.y * 0.5 + 0.5) * rect.height };
    };
    return {
      rows: this.shelfCovers.map((c, i) => ({ i, trackId: c.userData['trackId'], ...project(c) })),
      buttons: this.buttons.map((b) => ({ label: b.label, ...project(b.mesh) })),
      platter: project(this.platter),
    };
  }

  getState() {
    return {
      tracks: this.tracks.length,
      rows: this.shelfCovers.length,
      activeId: this.activeId,
      discSeated: this.discSeated,
      spinning: this.spinning,
      playing: this.playing,
      waveVisible: this.waveGroup.visible,
      energy: this.waveEnergy,
      discY: this.discGroup.position.y,
      discRotX: this.discGroup.rotation.x,
      flap: this.flap.rotation.y,
      discSpin: this.discSpin.rotation.y,
      coverVisible: this.coverGroup.visible,
      buttons: this.buttons.map((b) => b.label),
      scrollOffset: this.scrollOffset,
    };
  }
                  }
