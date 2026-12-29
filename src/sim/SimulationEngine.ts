import * as THREE from 'three';
import {
  DEFAULT_SIM_PARAMS,
  FIXED_DT,
  MAX_FRAME_DT,
  MIN_SPAWN_CLEARANCE,
  RIFLE_SCALE,
  TARGET_SPAWN_Z,
  WORLD_HALF_X,
  WORLD_MAX_Z,
  WORLD_MIN_Z,
  type DiscreteHudState,
  type FireMode,
  type GameMode,
  type SimParams,
} from './config';
import {
  BodycamChestRig,
  type BodycamMountConfig,
  type BodycamTelemetry,
} from '../camera/bodycamRig';
import {
  BodycamOpticsPipeline,
  CH2_FAR,
  CH2_NEAR,
  type Ch2OpticsConfig,
  type Ch2OpticsTelemetry,
} from '../camera/bodycamOptics';
import {
  PhysiologySystem,
  type Ch3PhysiologyConfig,
  type PhysiologySnapshot,
} from '../player/physiologySystem';
import {
  LocomotionSystem,
  type Ch4LocomotionConfig,
  type LocomotionSnapshot,
} from '../player/locomotionSystem';
import { ProceduralAudio } from './audio';
import { DebugOverlay } from './debug';
import { PhysicsWorld } from './physics';
import { SimPools } from './pools';
import { RagdollEntity, type BoneColliderUserData } from './ragdoll';
import { WeaponController, computeFloorRicochet, stepBallisticProjectile } from './weapon';
import { buildPtr9ct, type Ptr9ctRig } from '../three/buildPtr9ct';
import { createRifleMaterials, type RifleMaterials } from '../three/materials';
import { BOLT_MAX_STROKE } from '../three/firingPhysics';

export interface FastHudFrame {
  distance: number;
  ammo: number;
  maxAmmo: number;
  isReloading: boolean;
  isAiming: boolean;
  spread: number;
  exposureFlare: number;
  hitMarkerActive: boolean;
  hitMarkerHeadshot: boolean;
  hitPartLabel: string;
  hitPartOpacity: number;
  targetHp: number;
  targetAlive: boolean;
}

export interface SimulationCallbacks {
  onDiscreteState: (state: DiscreteHudState) => void;
  onFastHud: (frame: FastHudFrame) => void;
  onTelemetry?: (t: BodycamTelemetry) => void;
  onOpticsTelemetry?: (t: Ch2OpticsTelemetry) => void;
  onPhysiologyTelemetry?: (s: PhysiologySnapshot) => void;
  onLocomotionTelemetry?: (s: LocomotionSnapshot) => void;
  onRequestPause: () => void;
}

const GRAVITY_JUMP_SPEED = 4.6;
const BOLT_BASE_X = 0.28;
const MAG_BASE_Y = 0;

/**
 * Decoupled master simulation engine running 100% outside React state.
 * Owns Three.js renderer/scene, cannon-es 120Hz physics world, articulated ragdolls,
 * deterministic object pools, weapon controller, procedural Web Audio, and debug wireframes.
 */
export class SimulationEngine {
  private readonly container: HTMLElement;
  private readonly callbacks: SimulationCallbacks;

  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly rifleMats: RifleMaterials;
  private readonly rig: Ptr9ctRig;
  private readonly weaponPivot: THREE.Group;
  private readonly muzzleSocket = new THREE.Object3D();
  private readonly ejectionPortSocket = new THREE.Object3D();
  private readonly magBasePos = new THREE.Vector3();

  public readonly physics: PhysicsWorld;
  public readonly pools: SimPools;
  public readonly audio: ProceduralAudio;
  public readonly weapon: WeaponController;
  public readonly chestRig: BodycamChestRig;
  public readonly optics: BodycamOpticsPipeline;
  public readonly physiology: PhysiologySystem;
  public readonly locomotion: LocomotionSystem;
  public readonly debug: DebugOverlay;

  public params: SimParams = { ...DEFAULT_SIM_PARAMS };
  private mode: GameMode = 'title';
  private debugOpen = false;

  private readonly entities: RagdollEntity[] = [];
  private activeTarget: RagdollEntity | null = null;
  private nextEntityId = 1;
  private respawnTimer = -1;

  // Player kinematics: y = 0 on ground (chest height & upright locomotion offsets come from rig hierarchy!)
  private readonly playerPos = new THREE.Vector3(0, 0, 0);
  private readonly playerVel = new THREE.Vector3();
  private onGround = true;
  private exposureFlare = 0;
  private prevPhysYaw = 0;
  private lastClampedDt = 1 / 60;
  private telemetryTimer = 0;

  // Input state
  private readonly keys = new Set<string>();
  private pointerLocked = false;
  private skipMouseMovesAfterLock = 0;

  // Stats pushed only on discrete events (zero per-frame React setState!)
  private shots = 0;
  private hits = 0;
  private kills = 0;
  private headshots = 0;
  private lastHitPart: string | null = null;
  private lastHitHeadshot = false;
  private lastHitAge = 99;
  private hitMarkerTimer = 0;

  // Loop management
  private readonly isSoftwareGl: boolean;
  private rafId = 0;
  private softwareTimer = 0;
  private disposed = false;
  private lastPerfTime = 0;
  private lastDiscreteEmit = '';

  // Raycast helpers (zero per-frame allocations)
  private readonly raycaster = new THREE.Raycaster();
  private readonly floorPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private readonly _rayDir = new THREE.Vector3();
  private readonly _raySegVec = new THREE.Vector3();
  private readonly _hitFloorPt = new THREE.Vector3();
  private readonly _floorNorm = new THREE.Vector3(0, 1, 0);
  private readonly _muzzleWorld = new THREE.Vector3();
  private readonly _muzzleQuat = new THREE.Quaternion();
  private readonly _barrelFwd = new THREE.Vector3();
  private readonly _ejectWorld = new THREE.Vector3();
  private readonly _camWorld = new THREE.Vector3();
  private readonly _camQuat = new THREE.Quaternion();
  private readonly _camRight = new THREE.Vector3();
  private readonly _camUp = new THREE.Vector3();
  private readonly _camFwd = new THREE.Vector3();
  private readonly _woundWorld = new THREE.Vector3();

  // Bound event listeners for clean teardown
  private readonly onResizeBound: () => void;
  private readonly onKeyDownBound: (e: KeyboardEvent) => void;
  private readonly onKeyUpBound: (e: KeyboardEvent) => void;
  private readonly onMouseDownBound: (e: MouseEvent) => void;
  private readonly onMouseUpBound: (e: MouseEvent) => void;
  private readonly onMouseMoveBound: (e: MouseEvent) => void;
  private readonly onContextMenuBound: (e: MouseEvent) => void;
  private readonly onPointerLockChangeBound: () => void;
  private readonly onWindowBlurBound: () => void;

  // Floor & visual disposables
  private readonly floorGeo: THREE.PlaneGeometry;
  private readonly floorMat: THREE.MeshStandardMaterial;
  private readonly gridTex: THREE.CanvasTexture;
  private readonly laserDotGeo: THREE.SphereGeometry;
  private readonly laserDotMat: THREE.MeshBasicMaterial;
  private readonly laserDot: THREE.Mesh;

  constructor(container: HTMLElement, initialMode: GameMode, callbacks: SimulationCallbacks) {
    this.container = container;
    this.mode = initialMode;
    this.callbacks = callbacks;

    // 1. Renderer setup with software WebGL detection (SwiftShader compatibility)
    const canvas = document.createElement('canvas');
    canvas.setAttribute('data-testid', 'range-canvas');
    canvas.style.display = 'block';
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    container.appendChild(canvas);

    const glProbe = canvas.getContext('webgl2') || canvas.getContext('webgl');
    let rendererStr = '';
    if (glProbe) {
      const ext = glProbe.getExtension('WEBGL_debug_renderer_info');
      rendererStr = ext ? String(glProbe.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : '';
    }
    this.isSoftwareGl = /swiftshader|llvmpipe|software/i.test(rendererStr);

    const renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.isSoftwareGl ? 1 : 2));
    renderer.setSize(container.clientWidth || window.innerWidth, container.clientHeight || window.innerHeight);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.04;
    renderer.shadowMap.enabled = !this.isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer = renderer;

    // 2. Clean minimal white test range scene (Phase 1 scope — no art props)
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0xf4f5f7);
    scene.fog = new THREE.Fog(0xf4f5f7, 34, 88);
    this.scene = scene;

    const aspect = (container.clientWidth || window.innerWidth) / Math.max(1, container.clientHeight || window.innerHeight);
    const camera = new THREE.PerspectiveCamera(this.params.bodycamFov, aspect, CH2_NEAR, CH2_FAR);
    camera.rotation.order = 'YXZ';
    this.camera = camera;

    // Exact Chapter 1 8-node gimbal-free chest-mounted bodycam rig
    this.chestRig = new BodycamChestRig(camera, {
      enabled: this.params.bodycamMode,
    });
    scene.add(this.chestRig.playerBodyRoot);

    // Chapter 2 lean 3-pass WebGL2 Bodycam Optics & Post-Process Pipeline
    this.optics = new BodycamOpticsPipeline(renderer, scene, camera, this.isSoftwareGl, {
      enabled: this.params.opticsEnabled,
    });
    if (this.optics.config.enabled) {
      camera.fov = this.optics.config.fov;
      camera.updateProjectionMatrix();
    }

    // Chapter 3 Stress, Adrenaline & Physiology System (single source of truth for breathing!)
    this.physiology = new PhysiologySystem();

    // Chapter 4 Weighted Player Locomotion & Body Weight System (single source of truth for footsteps!)
    this.locomotion = new LocomotionSystem();
    this.locomotion.setFootstepListener((_foot, intensity) => {
      this.audio.playFootstep(this.locomotion.isSprinting || intensity > 0.78);
    });

    // Crisp neutral studio lighting for clear silhouette, gunmetal contours & wound contrast
    const hemi = new THREE.HemisphereLight(0xffffff, 0xe2e5eb, 1.45);
    scene.add(hemi);

    const dirLight = new THREE.DirectionalLight(0xffffff, 1.55);
    dirLight.position.set(12, 22, 14);
    if (!this.isSoftwareGl) {
      dirLight.castShadow = true;
      dirLight.shadow.mapSize.set(1024, 1024);
      dirLight.shadow.camera.near = 2;
      dirLight.shadow.camera.far = 65;
      dirLight.shadow.camera.left = -22;
      dirLight.shadow.camera.right = 22;
      dirLight.shadow.camera.top = 22;
      dirLight.shadow.camera.bottom = -22;
      dirLight.shadow.bias = -0.0005;
    }
    scene.add(dirLight);

    const rim = new THREE.DirectionalLight(0xf3f6fb, 0.95);
    rim.position.set(-10, 8, -16);
    scene.add(rim);

    // Subtle gridded white test range floor so depth, velocity & gravity drop read clearly
    this.gridTex = this.createFloorGridTex();
    this.floorGeo = new THREE.PlaneGeometry(140, 140);
    this.floorMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: this.gridTex,
      roughness: 0.94,
      metalness: 0.0,
    });
    const floor = new THREE.Mesh(this.floorGeo, this.floorMat);
    floor.rotation.x = -Math.PI * 0.5;
    floor.receiveShadow = !this.isSoftwareGl;
    scene.add(floor);

    // 3. Core simulation subsystems
    this.physics = new PhysicsWorld(this.params.gravity);
    this.audio = new ProceduralAudio();
    this.pools = new SimPools(scene, this.physics);
    this.weapon = new WeaponController();
    this.debug = new DebugOverlay(scene);

    // Optional subtle low-opacity barrel-aligned laser dot (toggled in Tab Debug)
    this.laserDotGeo = new THREE.SphereGeometry(0.014, 8, 6);
    this.laserDotMat = new THREE.MeshBasicMaterial({
      color: 0xff2222,
      transparent: true,
      opacity: 0.68,
      depthTest: false,
    });
    this.laserDot = new THREE.Mesh(this.laserDotGeo, this.laserDotMat);
    this.laserDot.renderOrder = 999;
    this.laserDot.visible = false;
    scene.add(this.laserDot);

    // Route physics collide foley strictly gated by |v_rel| > 1.2 m/s
    this.physics.setContactListener((ev) => {
      if (ev.kind === 'casing_floor') {
        this.audio.playCasingBounce(ev.impactSpeed);
      } else if (ev.kind === 'head_floor') {
        this.audio.playHeadFloorKnock(ev.impactSpeed);
      } else {
        this.audio.playLimbFloorThud(ev.impactSpeed);
      }
    });

    // 4. Mount PTR 9CT SBR weapon rig onto proper shoulder-pivot root attached to camera
    this.rifleMats = createRifleMaterials(
      this.isSoftwareGl ? 1 : Math.min(8, this.renderer.capabilities.getMaxAnisotropy()),
    );
    this.rig = buildPtr9ct(this.rifleMats, this.isSoftwareGl);

    // Hide legacy built-in casings & smoke meshes (replaced by unified SimPools rigid bodies)
    for (const c of this.rig.casings) c.visible = false;
    for (const s of this.rig.smokeMeshes) s.visible = false;
    for (const m of this.rig.muzzleFlashMats) {
      m.blending = THREE.AdditiveBlending;
      m.depthWrite = false;
      m.transparent = true;
    }
    this.rig.muzzleFlashGroup.visible = false;
    this.rig.muzzleLight.intensity = 0;

    // Attach exact live socket Object3Ds inside rifle local frame
    this.muzzleSocket.position.set(-3.34, 0.0, 0.0);
    this.ejectionPortSocket.position.set(0.28, 0.16, -0.22);
    this.rig.root.add(this.muzzleSocket);
    this.rig.root.add(this.ejectionPortSocket);

    this.magBasePos.copy(this.rig.magGroup.position);

    const weaponPivot = new THREE.Group();
    this.rig.root.scale.setScalar(RIFLE_SCALE);
    this.rig.root.rotation.y = -Math.PI * 0.5; // barrel (-X local) points straight down -Z!
    weaponPivot.add(this.rig.root);
    weaponPivot.position.set(0.175, -0.155, -0.355);
    camera.add(weaponPivot);
    this.weaponPivot = weaponPivot;

    // 5. Spawn first standing target at 18m facing shooter (+Z)
    this.spawnTarget(0, TARGET_SPAWN_Z);

    // 6. Bind DOM listeners
    this.onResizeBound = this.handleResize.bind(this);
    this.onKeyDownBound = this.handleKeyDown.bind(this);
    this.onKeyUpBound = this.handleKeyUp.bind(this);
    this.onMouseDownBound = this.handleMouseDown.bind(this);
    this.onMouseUpBound = this.handleMouseUp.bind(this);
    this.onMouseMoveBound = this.handleMouseMove.bind(this);
    this.onContextMenuBound = (e: MouseEvent) => e.preventDefault();
    this.onPointerLockChangeBound = this.handlePointerLockChange.bind(this);
    this.onWindowBlurBound = () => {
      this.keys.clear();
      this.weapon.setTrigger(false);
      this.weapon.setAiming(false);
    };

    window.addEventListener('resize', this.onResizeBound);
    window.addEventListener('keydown', this.onKeyDownBound);
    window.addEventListener('keyup', this.onKeyUpBound);
    canvas.addEventListener('mousedown', this.onMouseDownBound);
    window.addEventListener('mouseup', this.onMouseUpBound);
    window.addEventListener('mousemove', this.onMouseMoveBound);
    canvas.addEventListener('contextmenu', this.onContextMenuBound);
    document.addEventListener('pointerlockchange', this.onPointerLockChangeBound);
    window.addEventListener('blur', this.onWindowBlurBound);

    this.emitDiscrete(true);
    this.lastPerfTime = performance.now();
    this.scheduleNextFrame();
  }

  private createFloorGridTex(): THREE.CanvasTexture {
    const size = 256;
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#f4f5f7';
    ctx.fillRect(0, 0, size, size);
    ctx.strokeStyle = 'rgba(20, 24, 30, 0.055)';
    ctx.lineWidth = 2;
    ctx.strokeRect(0, 0, size, size);
    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(70, 70);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  public setMode(next: GameMode): void {
    const wasPausedOrTitle = this.mode !== 'playing';
    this.mode = next;
    if (next !== 'playing') {
      this.keys.clear();
      this.weapon.setTrigger(false);
      this.weapon.setAiming(false);
    }
    if (next === 'playing' && wasPausedOrTitle) {
      this.optics.resetHistory();
    }
    this.emitDiscrete(true);
  }

  public setDebugOpen(open: boolean): void {
    this.debugOpen = open;
    if (open) {
      this.exitLock();
      this.weapon.setTrigger(false);
    }
    this.emitDiscrete(true);
  }

  public toggleDebugPanel(): void {
    this.setDebugOpen(!this.debugOpen);
  }

  public updateParams(partial: Partial<SimParams>): void {
    this.params = { ...this.params, ...partial };
    if (partial.gravity !== undefined) {
      this.physics.setGravity(this.params.gravity);
    }
    if (partial.jointDamping !== undefined) {
      for (let i = 0; i < this.entities.length; i++) {
        this.entities[i].setJointDamping(this.params.jointDamping);
      }
    }
    if (partial.fireMode !== undefined) {
      this.weapon.setFireMode(this.params.fireMode);
    }
    if (partial.bodycamMode !== undefined) {
      this.chestRig.setConfig({ enabled: partial.bodycamMode });
    }
    if (partial.opticsEnabled !== undefined) {
      this.optics.setConfig({ enabled: partial.opticsEnabled });
    }
    if (partial.keepCorpses === false) {
      this.pruneCorpses(0);
    } else if (partial.maxCorpses !== undefined) {
      this.pruneCorpses(this.params.maxCorpses);
    }
    this.emitDiscrete(true);
  }

  public setCh1Config(partial: Partial<BodycamMountConfig>): void {
    this.chestRig.setConfig(partial);
    if (partial.enabled !== undefined && this.params.bodycamMode !== partial.enabled) {
      this.params.bodycamMode = partial.enabled;
      this.emitDiscrete(true);
    }
  }

  public resetCh1Config(): BodycamMountConfig {
    this.chestRig.resetConfigDefaults();
    this.params.bodycamMode = this.chestRig.config.enabled;
    this.emitDiscrete(true);
    return { ...this.chestRig.config };
  }

  public getCh1Config(): BodycamMountConfig {
    return this.chestRig.config;
  }

  public setCh2Config(partial: Partial<Ch2OpticsConfig>): void {
    this.optics.setConfig(partial);
    if (partial.enabled !== undefined && this.params.opticsEnabled !== partial.enabled) {
      this.params.opticsEnabled = partial.enabled;
      this.emitDiscrete(true);
    }
  }

  public resetCh2Config(): Ch2OpticsConfig {
    this.optics.resetConfigDefaults();
    this.params.opticsEnabled = this.optics.config.enabled;
    this.emitDiscrete(true);
    return { ...this.optics.config };
  }

  public getCh2Config(): Ch2OpticsConfig {
    return this.optics.config;
  }

  public triggerFlashDip(strength = 1.0): void {
    this.optics.triggerFlashExposureDip(strength);
  }

  public setCh3Config(partial: Partial<Ch3PhysiologyConfig>): void {
    this.physiology.setConfig(partial);
    if (partial.enabled === false) {
      this.chestRig.setExternalBreathOverride(false);
      this.chestRig.externalHooksNode.position.set(0, 0, 0);
      this.chestRig.externalHooksNode.rotation.set(0, 0, 0);
      this.optics.setStressUniforms(0, 0, 0, 0);
    }
  }

  public resetCh3Config(): Ch3PhysiologyConfig {
    this.physiology.resetConfigDefaults();
    return { ...this.physiology.config };
  }

  public getCh3Config(): Ch3PhysiologyConfig {
    return this.physiology.config;
  }

  public triggerStartleSpike(): void {
    this.physiology.triggerStartleSpike();
  }

  public setMaxAdrenaline(): void {
    this.physiology.setMaxAdrenaline();
  }

  public setExhausted(): void {
    this.physiology.setExhausted();
  }

  public calmResetPhysiology(): void {
    this.physiology.reset();
    this.optics.setStressUniforms(0, 0, 0, 0);
  }

  public setCh4Config(partial: Partial<Ch4LocomotionConfig>): void {
    this.locomotion.setConfig(partial);
  }

  public resetCh4Config(): Ch4LocomotionConfig {
    this.locomotion.resetConfigDefaults();
    return { ...this.locomotion.config };
  }

  public getCh4Config(): Ch4LocomotionConfig {
    return this.locomotion.config;
  }

  public stepOneFrame(): void {
    this.audio.unlock();
    const simTime = this.physics.getSimTime();
    this.physics.stepOnce(
      (dt) => {
        for (let i = 0; i < this.entities.length; i++) {
          this.entities[i].updateKinematicPose(dt, simTime);
        }
      },
      (dt) => {
        for (let i = 0; i < this.entities.length; i++) {
          this.entities[i].postSubStepDynamic(dt);
        }
        this.stepProjectiles(dt);
      },
    );
    this.pools.update(FIXED_DT, this.params.gravity);
    for (let i = 0; i < this.entities.length; i++) {
      this.entities[i].syncVisuals();
    }
    this.debug.update(this.entities, this.params);
  }

  public setMuted(muted: boolean): void {
    this.audio.setMuted(muted);
    this.emitDiscrete(true);
  }

  public requestLock(): void {
    this.audio.unlock();
    if (this.debugOpen) return;
    try {
      const p = this.renderer.domElement.requestPointerLock() as unknown as Promise<void> | undefined;
      if (p && typeof p.catch === 'function') p.catch(() => {});
    } catch {
      // Headless browsers without gesture lock fall back gracefully
    }
  }

  public exitLock(): void {
    if (document.pointerLockElement) {
      try {
        document.exitPointerLock();
      } catch {
        // Ignore
      }
    }
  }

  /** Finds a safe spawn XZ coordinate at least 1.3m clear of existing corpses/targets */
  private findSafeSpawnXZ(preferredX?: number, preferredZ = TARGET_SPAWN_Z): { x: number; z: number } {
    if (preferredX !== undefined) {
      return { x: preferredX, z: preferredZ };
    }
    const candidateSlots: Array<[number, number]> = [
      [0, TARGET_SPAWN_Z],
      [1.8, TARGET_SPAWN_Z],
      [-1.8, TARGET_SPAWN_Z],
      [3.4, TARGET_SPAWN_Z],
      [-3.4, TARGET_SPAWN_Z],
      [0.9, TARGET_SPAWN_Z - 2.2],
      [-0.9, TARGET_SPAWN_Z - 2.2],
      [2.6, TARGET_SPAWN_Z - 2.4],
      [-2.6, TARGET_SPAWN_Z - 2.4],
      [0, TARGET_SPAWN_Z - 4.0],
    ];
    for (const [cx, cz] of candidateSlots) {
      let clear = true;
      for (const e of this.entities) {
        const pos = e.getXZ();
        if (Math.hypot(cx - pos.x, cz - pos.z) < MIN_SPAWN_CLEARANCE) {
          clear = false;
          break;
        }
      }
      if (clear) return { x: cx, z: cz };
    }
    // Fallback ring offset if crowded
    const angle = (this.nextEntityId * 2.15) % (Math.PI * 2);
    return {
      x: Math.cos(angle) * 4.5,
      z: TARGET_SPAWN_Z - 2.0 + Math.sin(angle) * 2.5,
    };
  }

  public spawnTarget(x?: number, z = TARGET_SPAWN_Z): void {
    // Enforce corpse cap or remove dead targets if keepCorpses is OFF
    if (!this.params.keepCorpses) {
      this.pruneCorpses(0);
    } else {
      this.pruneCorpses(this.params.maxCorpses);
    }

    const pos = this.findSafeSpawnXZ(x, z);
    const id = this.nextEntityId++;
    const ragdoll = new RagdollEntity(id, this.physics, pos.x, pos.z, id - 1, this.params.jointDamping);
    ragdoll.syncVisuals(); // Guaranteed grounded at y = 0 on frame 0!
    this.scene.add(ragdoll.root);
    this.entities.push(ragdoll);
    this.activeTarget = ragdoll;
    this.respawnTimer = -1;
    this.emitDiscrete(true);
  }

  private pruneCorpses(maxKeep: number): void {
    const dead = this.entities.filter((e) => !e.alive);
    let toRemove = dead.length - maxKeep;
    for (let i = 0; i < this.entities.length && toRemove > 0; i++) {
      const e = this.entities[i];
      if (!e.alive) {
        this.scene.remove(e.root);
        e.dispose();
        this.entities.splice(i, 1);
        i -= 1;
        toRemove -= 1;
      }
    }
  }

  /** Resets corpses, blood decals/pools, bullet holes, wound decals, rays, AND brass casings cleanly together! */
  public clearFloorAndPools(): void {
    this.pools.clearAll();
    this.debug.clearRays();
    this.physics.clearCooldowns();
    for (let i = this.entities.length - 1; i >= 0; i--) {
      const e = this.entities[i];
      if (!e.alive) {
        this.scene.remove(e.root);
        e.dispose();
        this.entities.splice(i, 1);
      } else {
        e.poolStarted = false;
        e.poolId = -1;
        e.woundNodes.length = 0;
      }
    }
    if (!this.entities.some((e) => e.alive)) {
      this.spawnTarget(0, TARGET_SPAWN_Z);
    }
    this.emitDiscrete(true);
  }

  public resetRange(): void {
    this.clearFloorAndPools();
    for (let i = 0; i < this.entities.length; i++) {
      this.scene.remove(this.entities[i].root);
      this.entities[i].dispose();
    }
    this.entities.length = 0;
    this.activeTarget = null;
    this.respawnTimer = -1;

    this.playerPos.set(0, 0, 0);
    this.playerVel.set(0, 0, 0);
    this.onGround = true;
    this.exposureFlare = 0;
    this.laserDot.visible = false;

    this.locomotion.reset();
    this.chestRig.setBodyPosition(0, 0, 0);
    this.chestRig.resetState();
    this.prevPhysYaw = 0;
    this.optics.resetHistory();
    this.optics.setStressUniforms(0, 0, 0, 0);
    this.physiology.reset();
    this.weapon.reset();
    this.physics.resetAccumulator();
    this.physics.clearCooldowns();

    this.shots = 0;
    this.hits = 0;
    this.kills = 0;
    this.headshots = 0;
    this.lastHitPart = null;
    this.lastHitHeadshot = false;
    this.lastHitAge = 99;
    this.hitMarkerTimer = 0;

    this.spawnTarget(0, TARGET_SPAWN_Z);
    this.emitDiscrete(true);
  }

  private handleResize(): void {
    if (this.disposed) return;
    const w = this.container.clientWidth || window.innerWidth;
    const h = Math.max(1, this.container.clientHeight || window.innerHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    this.optics.resize(w, h);
  }

  private handlePointerLockChange(): void {
    const locked = document.pointerLockElement === this.renderer.domElement;
    this.pointerLocked = locked;
    if (locked) {
      // Strictly discard the first 2 mousemove spikes right after locking/resuming!
      this.skipMouseMovesAfterLock = 2;
    } else if (this.mode === 'playing' && !this.debugOpen) {
      this.keys.clear();
      this.weapon.setTrigger(false);
      this.weapon.setAiming(false);
      this.callbacks.onRequestPause();
    }
  }

  private handleKeyDown(e: KeyboardEvent): void {
    if (e.code === 'Tab' || e.code === 'F1') {
      e.preventDefault();
      if (this.mode !== 'title') {
        this.toggleDebugPanel();
      }
      return;
    }
    if (this.mode !== 'playing') return;

    if (e.code === 'KeyZ') {
      if (!e.repeat) {
        this.locomotion.toggleCrouch();
      }
      return;
    }

    if (
      e.code === 'KeyW' ||
      e.code === 'KeyA' ||
      e.code === 'KeyS' ||
      e.code === 'KeyD' ||
      e.code === 'KeyQ' ||
      e.code === 'KeyE' ||
      e.code === 'KeyC' ||
      e.code === 'ShiftLeft' ||
      e.code === 'ShiftRight' ||
      e.code === 'Space'
    ) {
      this.keys.add(e.code);
      if (e.code === 'Space' || e.code === 'KeyC') e.preventDefault();
    } else if (e.code === 'KeyR') {
      if (this.weapon.startReload()) {
        this.physiology.onReloadStart();
        this.emitDiscrete(true);
      }
    } else if (e.code === 'KeyB') {
      const nextMode: FireMode = this.weapon.toggleFireMode();
      this.params.fireMode = nextMode;
      this.emitDiscrete(true);
    }
  }

  private handleKeyUp(e: KeyboardEvent): void {
    this.keys.delete(e.code);
  }

  private handleMouseDown(e: MouseEvent): void {
    if (this.mode !== 'playing') return;
    this.audio.unlock();
    if (e.button === 0) {
      this.weapon.setTrigger(true);
      if (!this.pointerLocked && !this.debugOpen) {
        this.requestLock();
      }
    } else if (e.button === 2) {
      this.weapon.setAiming(true);
    }
  }

  private handleMouseUp(e: MouseEvent): void {
    if (e.button === 0) {
      this.weapon.setTrigger(false);
    } else if (e.button === 2) {
      this.weapon.setAiming(false);
    }
  }

  private handleMouseMove(e: MouseEvent): void {
    if (this.mode !== 'playing' || !this.pointerLocked) return;
    if (this.skipMouseMovesAfterLock > 0) {
      this.skipMouseMovesAfterLock -= 1;
      return;
    }
    // Spike clamp guard against browser pointer-lock glitches (<= 350 px per event)
    const dx = Math.max(-350, Math.min(350, e.movementX));
    const dy = Math.max(-350, Math.min(350, e.movementY));
    const sens = this.weapon.adsBlend > 0.5 ? 0.00145 : 0.00235;
    this.chestRig.feedLookDelta(-dx * sens, -dy * sens, this.lastClampedDt);
    this.weapon.feedLookInput(dx, dy);
  }

  private scheduleNextFrame(): void {
    if (this.disposed) return;
    if (this.isSoftwareGl) {
      this.softwareTimer = window.setTimeout(() => {
        this.rafId = requestAnimationFrame(() => this.tick());
      }, 65);
    } else {
      this.rafId = requestAnimationFrame(() => this.tick());
    }
  }

  private tick(): void {
    if (this.disposed) return;
    const now = performance.now();
    const rawDt = Math.max(0.001, (now - this.lastPerfTime) * 0.001);
    this.lastPerfTime = now;

    // Strictly clamp raw frame delta so tab switches or pauses never explode joints!
    const clampedDt = Math.min(rawDt, MAX_FRAME_DT);
    this.lastClampedDt = clampedDt;

    if (this.mode === 'playing') {
      const scaledDt = this.params.physicsPaused ? 0 : clampedDt * this.params.timeScale;

      this.updatePlayerMovement(clampedDt);
      this.updateWeaponAndCamera(clampedDt, scaledDt);

      // Locked 120Hz fixed-timestep accumulator (rawDt clamped <= 0.05, multiplied by timeScale BEFORE accumulating)
      if (!this.params.physicsPaused && scaledDt > 0) {
        this.physics.advance(
          scaledDt,
          (subDt) => {
            const simTime = this.physics.getSimTime();
            for (let i = 0; i < this.entities.length; i++) {
              this.entities[i].updateKinematicPose(subDt, simTime);
            }
          },
          (subDt) => {
            for (let i = 0; i < this.entities.length; i++) {
              this.entities[i].postSubStepDynamic(subDt);
            }
            this.stepProjectiles(subDt);
          },
        );
        this.pools.update(scaledDt, this.params.gravity);
        this.updateBloodPoolsAndRespawn(scaledDt);
      }

      for (let i = 0; i < this.entities.length; i++) {
        this.entities[i].syncVisuals();
      }
      this.debug.update(this.entities, this.params);
      this.pushFastHud();

      // Throttled ~10 Hz telemetry push ONLY while Debug panel is open (zero React per-frame state!)
      if (
        this.debugOpen &&
        (this.callbacks.onTelemetry ||
          this.callbacks.onOpticsTelemetry ||
          this.callbacks.onPhysiologyTelemetry ||
          this.callbacks.onLocomotionTelemetry)
      ) {
        this.telemetryTimer += clampedDt;
        if (this.telemetryTimer >= 0.1) {
          this.telemetryTimer = 0;
          this.callbacks.onTelemetry?.(this.chestRig.getTelemetry());
          this.callbacks.onOpticsTelemetry?.(this.optics.getTelemetry());
          this.callbacks.onPhysiologyTelemetry?.(this.physiology.getSnapshot());
          this.callbacks.onLocomotionTelemetry?.(this.locomotion.getSnapshot());
        }
      }
    } else if (this.mode === 'title') {
      // Clean kinematic idle breathing on title screen (zero wobble!)
      const simTime = this.physics.getSimTime();
      this.physics.advance(
        clampedDt,
        (subDt) => {
          for (let i = 0; i < this.entities.length; i++) {
            this.entities[i].updateKinematicPose(subDt, simTime);
          }
        },
        (subDt) => {
          for (let i = 0; i < this.entities.length; i++) {
            this.entities[i].postSubStepDynamic(subDt);
          }
        },
      );
      for (let i = 0; i < this.entities.length; i++) {
        this.entities[i].syncVisuals();
      }
      this.updateWeaponAndCamera(clampedDt, 0);
    }

    if (this.hitMarkerTimer > 0) this.hitMarkerTimer = Math.max(0, this.hitMarkerTimer - clampedDt);
    this.lastHitAge += clampedDt;

    const simPaused = this.mode === 'playing' && this.params.physicsPaused;
    if (this.optics.config.enabled) {
      this.updateOpticsFocusDistance();
    }
    this.optics.render(clampedDt, simPaused);
    this.scheduleNextFrame();
  }

  /** Lightweight center-screen raycast for hyperfocal DoF autofocus hunting spring. */
  private updateOpticsFocusDistance(): void {
    this.camera.getWorldPosition(this._camWorld);
    this.camera.getWorldDirection(this._camFwd).normalize();
    let bestDist = 36.0;

    const allHitMeshes: THREE.Mesh[] = [];
    for (let i = 0; i < this.entities.length; i++) {
      const hm = this.entities[i].hitMeshes;
      for (let j = 0; j < hm.length; j++) allHitMeshes.push(hm[j]);
    }
    if (allHitMeshes.length > 0) {
      this.raycaster.set(this._camWorld, this._camFwd);
      this.raycaster.near = 0.05;
      this.raycaster.far = bestDist;
      const hits = this.raycaster.intersectObjects(allHitMeshes, false);
      if (hits.length > 0 && hits[0].distance < bestDist) {
        bestDist = hits[0].distance;
      }
    }
    const ray = new THREE.Ray(this._camWorld, this._camFwd);
    if (ray.intersectPlane(this.floorPlane, this._hitFloorPt)) {
      const d = this._camWorld.distanceTo(this._hitFloorPt);
      if (d > 0.05 && d < bestDist) {
        bestDist = d;
      }
    }
    this.optics.setFocusTarget(bestDist);
  }

  private updatePlayerMovement(dt: number): void {
    const simPaused = this.mode === 'playing' && this.params.physicsPaused;
    let moveX = 0;
    let moveZ = 0;
    if (this.keys.has('KeyD')) moveX += 1;
    if (this.keys.has('KeyA')) moveX -= 1;
    if (this.keys.has('KeyW')) moveZ -= 1; // forward = -Z
    if (this.keys.has('KeyS')) moveZ += 1; // back = +Z

    const leanInput = (this.keys.has('KeyE') ? 1 : 0) - (this.keys.has('KeyQ') ? 1 : 0);
    const shiftHeld = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');

    // Derive horizontal movement basis STRICTLY from SpineYawNode flattened to y = 0!
    const moveYaw = this.chestRig.getMovementYaw();
    const locoScale = simPaused ? 0 : this.params.timeScale;

    this.locomotion.update(dt, locoScale, {
      moveX,
      moveZ,
      shiftHeld,
      isAiming: this.weapon.isAiming,
      leanInput,
      moveYaw,
      onGround: this.onGround,
      paused: simPaused,
    });

    const locoOut = this.locomotion.output;
    this.playerVel.x = locoOut.worldVelX;
    this.playerVel.z = locoOut.worldVelZ;

    if (!simPaused) {
      if (this.keys.has('Space') && this.onGround) {
        this.playerVel.y = GRAVITY_JUMP_SPEED;
        this.onGround = false;
      }
      const moveDt = dt * this.params.timeScale;
      this.playerVel.y += this.params.gravity * moveDt;
      this.playerPos.addScaledVector(this.playerVel, moveDt);
      if (this.playerPos.y <= 0) {
        this.playerPos.y = 0;
        this.playerVel.y = 0;
        this.onGround = true;
      }
    }

    // Clamp player inside white test range bounds
    this.playerPos.x = Math.max(-WORLD_HALF_X, Math.min(WORLD_HALF_X, this.playerPos.x));
    this.playerPos.z = Math.max(WORLD_MIN_Z, Math.min(WORLD_MAX_Z, this.playerPos.z));

    // PlayerBodyRoot sits strictly on ground (y = 0 when grounded; jump height >= 0)
    this.chestRig.setBodyPosition(this.playerPos.x, this.playerPos.y, this.playerPos.z);

    // Upright world-Y locomotion translations strictly in LocomotionOffsetNode (safe at -70° pitch!)
    this.chestRig.setLocomotionOffset(locoOut.offsetX, locoOut.offsetY, locoOut.offsetZ);
    this.chestRig.setTurnAgilityFactor(locoOut.turnAgilityFactor);

    // Feed local strafe velocity to clamped weapon sway
    const sinY = Math.sin(moveYaw);
    const cosY = Math.cos(moveYaw);
    const localRightVel = cosY * this.playerVel.x - sinY * this.playerVel.z;
    const localFwdVel = -sinY * this.playerVel.x - cosY * this.playerVel.z;
    this.weapon.feedStrafeInput(localRightVel, localFwdVel);
  }

  private updateWeaponAndCamera(clampedDt: number, scaledDt: number): void {
    const horizSpeed = this.locomotion.speedMps;
    const isMoving = horizSpeed > 0.35;
    const simPaused = this.mode === 'playing' && this.params.physicsPaused;
    const stepDt = this.mode === 'playing' ? (simPaused ? 0 : Math.min(clampedDt, scaledDt || clampedDt)) : clampedDt;
    const events = this.weapon.step(stepDt, isMoving);

    if (events.reloadStage) {
      this.audio.playReloadStage(events.reloadStage);
    }
    if (events.reloadComplete) {
      this.emitDiscrete(true);
    }
    if (events.dryFired) {
      this.audio.playDryFire();
      this.physiology.onDryFire();
    }

    // Feed unreturned weapon recoil climb/drift straight into rig target angles (flows through physical springs!)
    const drift = this.weapon.consumeUnrecoveredDrift();
    if (drift.dPitch !== 0 || drift.dYaw !== 0) {
      this.chestRig.addRecoilDrift(drift.dPitch, drift.dYaw);
    }

    // Update Chapter 3 Stress, Adrenaline & Physiology System (single source of truth for breathing!)
    // Shift hold-breath stays restricted strictly to stationary (speedMps < 0.25) + RMB (plus KeyC anytime).
    const wantHoldBreath =
      this.mode === 'playing' &&
      !simPaused &&
      (this.keys.has('KeyC') ||
        (this.keys.has('ShiftLeft') && horizSpeed < 0.25 && this.weapon.isAiming));
    const physScale = this.mode === 'playing' ? this.params.timeScale : 1.0;
    const locoOut = this.locomotion.output;
    this.physiology.update(
      clampedDt,
      physScale,
      this.mode === 'playing' ? horizSpeed : 0,
      this.mode === 'playing' && this.locomotion.isSprinting,
      wantHoldBreath,
      simPaused,
      this.mode === 'playing' ? locoOut.leanStrain : 0,
    );

    // Combine Chapter 3 micro-motion and Chapter 4 additive rotations cleanly in ExternalHooksNode!
    const locoRotX = this.mode === 'playing' ? locoOut.rotPitch : 0;
    const locoRotY = this.mode === 'playing' ? locoOut.rotYaw : 0;
    const locoRotZ = this.mode === 'playing' ? locoOut.rotRoll : 0;

    if (this.physiology.config.enabled) {
      const m = this.physiology.motion;
      this.chestRig.setExternalBreathOverride(true, m.breathPosY, m.breathPosZ, m.breathRotX, m.breathRotZ);
      this.chestRig.externalHooksNode.position.set(m.hookPosX, m.hookPosY, m.hookPosZ);
      this.chestRig.externalHooksNode.rotation.set(
        m.hookRotX + locoRotX,
        m.hookRotY + locoRotY,
        m.hookRotZ + locoRotZ,
      );
      this.optics.setStressUniforms(
        m.stressVignetteBoost,
        m.stressDesatBoost,
        m.stressContrastBoost,
        m.stressGrainBoost,
      );
    } else {
      this.chestRig.setExternalBreathOverride(false);
      this.chestRig.externalHooksNode.position.set(0, 0, 0);
      this.chestRig.externalHooksNode.rotation.set(locoRotX, locoRotY, locoRotZ);
      this.optics.setStressUniforms(0, 0, 0, 0);
    }

    // Update Chapter 1 9-node chest-mounted bodycam rig (fixed 120Hz symplectic Euler!)
    const rigScale = this.mode === 'playing' ? (simPaused ? 0 : this.params.timeScale) : 1.0;
    this.chestRig.update(clampedDt, rigScale);

    // Notify Chapter 3 of violent whip camera angular accelerations (400 ms cooldown inside)
    if (this.mode === 'playing' && !simPaused) {
      this.physiology.onCameraWhipAccel(this.chestRig.getYawAccelSmoothed());
    }

    // Feed signed horizontal yaw velocity to Chapter 2 CMOS rolling-shutter skew
    const yawVel = clampedDt > 0.0005 ? (this.chestRig.physYaw - this.prevPhysYaw) / clampedDt : 0;
    this.prevPhysYaw = this.chestRig.physYaw;
    this.optics.setYawVelocity(yawVel);

    // Decay subtle muzzle-flash exposure flare (legacy HUD field kept muted when Ch.2 shader runs)
    if (this.exposureFlare > 0) {
      this.exposureFlare = Math.max(0, this.exposureFlare - clampedDt * 10.5);
    }

    const locoSnap = this.locomotion.getSnapshot();
    const sprintActive = this.mode === 'playing' ? locoSnap.sprintFactor * (this.weapon.isAiming ? 0 : 1) : 0;
    const leanActive = this.mode === 'playing' ? locoSnap.leanValue : 0;

    const baseFov = this.optics.config.enabled ? this.optics.config.fov : this.params.bodycamFov;
    const targetFov = Math.max(40, Math.min(108, this.weapon.getCurrentFov(baseFov)));
    if (Math.abs(this.camera.fov - targetFov) > 0.04) {
      this.camera.fov = targetFov;
      this.camera.updateProjectionMatrix();
    }

    // Shoulder-pivot weapon viewmodel transform attached to PerspectiveCamera
    const a = this.weapon.adsBlend;
    const sp = sprintActive * (1 - a);
    const hipX = 0.175;
    const hipY = -0.155;
    const hipZ = -0.355;
    const adsX = 0.0;
    const adsY = -0.600 * RIFLE_SCALE; // exact HK diopter aperture / front post sightline!
    const adsZ = -0.325;

    const rPose = this.weapon.getReloadPose();
    const swayScale = 1 - a * 0.85;

    this.weaponPivot.position.set(
      hipX + (adsX - hipX) * a + this.weapon.sway.offsetX * swayScale - 0.055 * sp,
      hipY + (adsY - hipY) * a + this.weapon.sway.offsetY * swayScale + rPose.dropY - 0.088 * sp,
      hipZ + (adsZ - hipZ) * a + this.weapon.gunZ * 0.095 + 0.032 * sp,
    );
    this.weaponPivot.rotation.order = 'YXZ';
    this.weaponPivot.rotation.set(
      this.weapon.gunPitch * 0.12 + this.weapon.sway.pitch * swayScale + rPose.pitch - 0.22 * sp,
      this.weapon.gunYaw * 0.09 + this.weapon.sway.yaw * swayScale + 0.52 * sp,
      this.weapon.gunRoll * 0.14 + this.weapon.sway.roll * swayScale + rPose.roll - leanActive * 0.06 + 0.48 * sp,
    );

    // Reciprocating bolt carrier, trigger shoe, magazine reload slide & muzzle flash
    this.rig.boltCarrier.position.x = BOLT_BASE_X + this.weapon.boltStroke * BOLT_MAX_STROKE;
    this.rig.triggerShoe.rotation.z = this.weapon.triggerPull * 0.24;
    this.rig.magGroup.position.y = MAG_BASE_Y + rPose.magOffsetY;

    const flashOn = this.weapon.muzzleFlashTimer > 0;
    this.rig.muzzleFlashGroup.visible = flashOn;
    if (flashOn) {
      const f = this.weapon.muzzleFlashTimer / 0.04;
      this.rig.muzzleFlashGroup.scale.setScalar(0.95 + Math.random() * 0.75);
      this.rig.muzzleFlashGroup.rotation.x = Math.random() * Math.PI * 2;
      for (const m of this.rig.muzzleFlashMats) {
        m.opacity = 0.7 + f * 0.3;
      }
      this.rig.muzzleLight.intensity = f * 9.5;
    } else {
      this.rig.muzzleLight.intensity = 0;
    }

    // Refresh full 8-node hierarchy world matrices so laser dot AND firing share exact live barrel transform!
    this.chestRig.playerBodyRoot.updateMatrixWorld(true);

    // Check fire cadence strictly while playing and not paused
    if (this.mode === 'playing' && !this.params.physicsPaused && this.weapon.canFireNow()) {
      this.fireOnce(isMoving);
    }

    this.updateLaserDot();
  }

  private readWorldBarrelRay(): void {
    this.muzzleSocket.getWorldPosition(this._muzzleWorld);
    this.muzzleSocket.getWorldQuaternion(this._muzzleQuat);
    // In buildPtr9ct.ts local space, barrel points strictly along -X
    this._barrelFwd.set(-1, 0, 0).applyQuaternion(this._muzzleQuat).normalize();
  }

  private updateLaserDot(): void {
    if (!this.params.showLaser || this.mode !== 'playing') {
      this.laserDot.visible = false;
      return;
    }
    this.readWorldBarrelRay();
    const maxDist = 45;
    let bestDist = maxDist;

    const allHitMeshes: THREE.Mesh[] = [];
    for (let i = 0; i < this.entities.length; i++) {
      const hm = this.entities[i].hitMeshes;
      for (let j = 0; j < hm.length; j++) allHitMeshes.push(hm[j]);
    }
    if (allHitMeshes.length > 0) {
      this.raycaster.set(this._muzzleWorld, this._barrelFwd);
      this.raycaster.near = 0.05;
      this.raycaster.far = maxDist;
      const hits = this.raycaster.intersectObjects(allHitMeshes, false);
      if (hits.length > 0 && hits[0].distance < bestDist) {
        bestDist = hits[0].distance;
      }
    }

    const ray = new THREE.Ray(this._muzzleWorld, this._barrelFwd);
    if (ray.intersectPlane(this.floorPlane, this._hitFloorPt)) {
      const d = this._muzzleWorld.distanceTo(this._hitFloorPt);
      if (d > 0.05 && d < bestDist) {
        bestDist = d;
      }
    }

    this.laserDot.position.copy(this._muzzleWorld).addScaledVector(this._barrelFwd, Math.max(0.25, bestDist - 0.01));
    this.laserDot.visible = true;
  }

  private fireOnce(isMoving: boolean): void {
    this.chestRig.playerBodyRoot.updateMatrixWorld(true);
    this.readWorldBarrelRay();

    // True Single Source of Truth: bullets fire strictly from actual world barrel tip + forward vector!
    const fired = this.weapon.fireShot(
      this._muzzleWorld,
      this._barrelFwd,
      this.params.recoilStrength,
      isMoving,
    );
    if (!fired) return;

    this.shots += 1;
    this.audio.playGunshot();
    this.exposureFlare = 1.0;
    this.optics.triggerFlashExposureDip(1.0);
    this.physiology.onShotFired(this.weapon.fireMode === 'auto');

    // Eject physical 9x19mm brass casing + soft smoke wisp using WORLD camera quaternion (never local 0!)
    this.ejectionPortSocket.getWorldPosition(this._ejectWorld);
    this.camera.getWorldQuaternion(this._camQuat);
    this._camRight.set(1, 0, 0).applyQuaternion(this._camQuat);
    this._camUp.set(0, 1, 0).applyQuaternion(this._camQuat);
    this.camera.getWorldDirection(this._camFwd).normalize();
    this.pools.spawnCasing(
      this._ejectWorld,
      this._camRight,
      this._camUp,
      this._camFwd,
      this.playerVel,
    );

    // Subtle rising propellant smoke wisps at muzzle & ejection port
    this.pools.spawnSmokeWisp(this._muzzleWorld, this._barrelFwd);
    this.pools.spawnSmokeWisp(this._ejectWorld, this._camRight);

    // Emit short tracer from actual world muzzle tip forward toward target impact plane
    const estEnd = this._muzzleWorld.clone().addScaledVector(fired.rayDir, 22);
    this.pools.spawnTracer(this._muzzleWorld, estEnd);

    this.emitDiscrete(false);
  }

  /**
   * Swept ballistic segment collision check against ALL living, falling, AND dead ragdoll colliders
   * plus the flat concrete floor plane (including shallow-angle ricochets).
   */
  private stepProjectiles(dt: number): void {
    const allHitMeshes: THREE.Mesh[] = [];
    for (let i = 0; i < this.entities.length; i++) {
      const hm = this.entities[i].hitMeshes;
      for (let j = 0; j < hm.length; j++) allHitMeshes.push(hm[j]);
    }

    for (let i = 0; i < this.weapon.projectiles.length; i++) {
      const proj = this.weapon.projectiles[i];
      if (!proj.active) continue;

      stepBallisticProjectile(proj, dt, this.params.gravity);
      this._raySegVec.subVectors(proj.pos, proj.prevPos);
      const segLen = this._raySegVec.length();
      if (segLen < 1e-4) continue;
      this._rayDir.copy(this._raySegVec).divideScalar(segLen);

      // Check ragdoll meshes FIRST (living + falling + dead corpses for post-mortem shooting!)
      let bodyHit: THREE.Intersection | null = null;
      if (allHitMeshes.length > 0) {
        this.raycaster.set(proj.prevPos, this._rayDir);
        this.raycaster.near = 0;
        this.raycaster.far = segLen;
        const hits = this.raycaster.intersectObjects(allHitMeshes, false);
        if (hits.length > 0) {
          bodyHit = hits[0];
        }
      }

      // Check concrete floor intersection along same segment
      const ray = new THREE.Ray(proj.prevPos, this._rayDir);
      let floorHitDist = Infinity;
      if (ray.intersectPlane(this.floorPlane, this._hitFloorPt)) {
        const d = proj.prevPos.distanceTo(this._hitFloorPt);
        if (d <= segLen && this._raySegVec.dot(this._hitFloorPt.clone().sub(proj.prevPos)) >= 0) {
          floorHitDist = d;
        }
      }

      if (bodyHit && bodyHit.distance <= floorHitDist) {
        this.resolveBodyHit(bodyHit, proj.prevPos, this._rayDir);
        proj.active = false;
      } else if (floorHitDist < Infinity) {
        this.resolveFloorHit(this._hitFloorPt, proj.prevPos, this._rayDir, proj.vel.length(), proj.isRicochet);
        proj.active = false;
      }
    }
  }

  private resolveBodyHit(hit: THREE.Intersection, segOrigin: THREE.Vector3, rayDir: THREE.Vector3): void {
    const tag = hit.object.userData as BoneColliderUserData | undefined;
    if (!tag) return;
    const entity = this.entities.find((e) => e.id === tag.entityId);
    if (!entity) return;

    const normal = hit.face ? hit.face.normal.clone().transformDirection(hit.object.matrixWorld).normalize() : rayDir.clone().negate();

    // Apply calibrated directional momentum AT the exact world hit point (post-mortem wakeable & clamped!)
    const res = entity.applyBallisticHit(
      tag.bodyPart,
      hit.point,
      rayDir,
      this.params.bulletImpulse,
      this.params.muscleDecayTime,
      this.params.corpseImpulseScale,
    );

    // Bone-parented wound decal (`bone.worldToLocal(hitPoint)`)
    const localWound = this.pools.spawnWoundDecal(tag.boneRef, hit.point, normal, res.headshot);
    entity.recordWoundNode(tag.boneRef, localWound);

    // Gravity-driven crimson arterial droplet spray (stamps floor decals ONLY when landing!)
    this.pools.spawnBloodSpray(hit.point, rayDir, normal, res.headshot);
    this.audio.playFleshHit(res.headshot);
    this.debug.recordRay(segOrigin, hit.point, normal, true);

    if (res.wasAlive) {
      this.hits += 1;
      if (res.killed) {
        this.kills += 1;
        if (res.headshot) this.headshots += 1;
        this.camera.getWorldPosition(this._camWorld);
        const killDist = this._camWorld.distanceTo(hit.point);
        this.physiology.onKill(killDist);
        if (entity === this.activeTarget) {
          this.respawnTimer = 2.2;
        }
      }
    }

    this.lastHitPart = res.label;
    this.lastHitHeadshot = res.headshot;
    this.lastHitAge = 0;
    this.hitMarkerTimer = 0.16;
    this.emitDiscrete(true);
  }

  private resolveFloorHit(
    point: THREE.Vector3,
    segOrigin: THREE.Vector3,
    rayDir: THREE.Vector3,
    speed: number,
    isRicochet: boolean,
  ): void {
    const { ricochet, reflectDir } = computeFloorRicochet(rayDir, this._floorNorm);
    this.pools.spawnBulletHole(point, this._floorNorm);
    this.pools.spawnFloorDust(point, reflectDir);
    this.audio.playFloorBulletHit(ricochet && !isRicochet);
    this.debug.recordRay(segOrigin, point, this._floorNorm, false);

    if (ricochet && !isRicochet) {
      this.weapon.spawnRicochet(point, reflectDir, speed);
    }
  }

  private updateBloodPoolsAndRespawn(dt: number): void {
    // Grow gradual blood pools directly under the lowest resting wound node of each corpse
    for (let i = 0; i < this.entities.length; i++) {
      const e = this.entities[i];
      if (!e.alive && e.isRestingLow()) {
        if (!e.poolStarted) {
          const hasWound = e.getLowestWoundWorldPos(this._woundWorld);
          if (hasWound) {
            e.poolId = this.pools.allocateBloodPool(this._woundWorld.x, this._woundWorld.z);
          } else {
            const torso = e.segments.get('torso')!.body;
            e.poolId = this.pools.allocateBloodPool(torso.position.x, torso.position.z);
          }
          e.poolStarted = true;
        } else if (e.poolId >= 0) {
          this.pools.growBloodPool(e.poolId, dt, 1.45);
        }
      }
    }

    if (this.respawnTimer >= 0) {
      this.respawnTimer -= dt;
      if (this.respawnTimer <= 0) {
        this.respawnTimer = -1;
        this.spawnTarget();
      }
    }
  }

  private getTargetDistance(): number {
    const t = this.activeTarget;
    if (!t) return 18;
    const pelvis = t.segments.get('pelvis')!.body;
    this.camera.getWorldPosition(this._camWorld);
    return Math.round(Math.hypot(pelvis.position.x - this._camWorld.x, pelvis.position.z - this._camWorld.z));
  }

  private pushFastHud(): void {
    const op =
      this.params.showHitLabels && this.lastHitPart && this.lastHitAge < 0.75
        ? this.lastHitAge < 0.35
          ? 0.95
          : Math.max(0, (0.75 - this.lastHitAge) / 0.4)
        : 0;

    this.callbacks.onFastHud({
      distance: this.getTargetDistance(),
      ammo: this.weapon.ammo,
      maxAmmo: this.weapon.maxAmmo,
      isReloading: this.weapon.isReloading,
      isAiming: this.weapon.isAiming,
      spread: this.weapon.spread,
      exposureFlare: 0,
      hitMarkerActive: this.hitMarkerTimer > 0,
      hitMarkerHeadshot: this.lastHitHeadshot,
      hitPartLabel: this.params.showHitLabels ? (this.lastHitPart ?? '') : '',
      hitPartOpacity: op,
      targetHp: this.activeTarget ? this.activeTarget.hp : 0,
      targetAlive: this.activeTarget ? this.activeTarget.alive : false,
    });
  }

  private emitDiscrete(force: boolean): void {
    const corpseCount = this.entities.filter((e) => !e.alive).length;
    const state: DiscreteHudState = {
      mode: this.mode,
      ammo: this.weapon.ammo,
      maxAmmo: this.weapon.maxAmmo,
      isReloading: this.weapon.isReloading,
      fireMode: this.weapon.fireMode,
      shots: this.shots,
      hits: this.hits,
      kills: this.kills,
      headshots: this.headshots,
      targetHp: this.activeTarget ? this.activeTarget.hp : 0,
      targetAlive: this.activeTarget ? this.activeTarget.alive : false,
      corpseCount,
      muted: this.audio.isMuted(),
      debugOpen: this.debugOpen,
      showHitLabels: this.params.showHitLabels,
      bodycamMode: this.params.bodycamMode,
      opticsEnabled: this.params.opticsEnabled,
      showCrosshair: this.params.showCrosshair,
      showLaser: this.params.showLaser,
      lastHitPart: this.lastHitPart,
      lastHitHeadshot: this.lastHitHeadshot,
    };
    const key = `${state.mode}|${state.ammo}|${state.isReloading}|${state.fireMode}|${state.kills}|${state.headshots}|${state.targetHp}|${state.corpseCount}|${state.muted}|${state.debugOpen}|${state.showHitLabels}|${state.bodycamMode}|${state.opticsEnabled}|${state.showCrosshair}|${state.showLaser}`;
    if (!force && key === this.lastDiscreteEmit) return;
    this.lastDiscreteEmit = key;
    this.callbacks.onDiscreteState(state);
  }

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.rafId);
    window.clearTimeout(this.softwareTimer);

    window.removeEventListener('resize', this.onResizeBound);
    window.removeEventListener('keydown', this.onKeyDownBound);
    window.removeEventListener('keyup', this.onKeyUpBound);
    this.renderer.domElement.removeEventListener('mousedown', this.onMouseDownBound);
    window.removeEventListener('mouseup', this.onMouseUpBound);
    window.removeEventListener('mousemove', this.onMouseMoveBound);
    this.renderer.domElement.removeEventListener('contextmenu', this.onContextMenuBound);
    document.removeEventListener('pointerlockchange', this.onPointerLockChangeBound);
    window.removeEventListener('blur', this.onWindowBlurBound);

    for (let i = 0; i < this.entities.length; i++) {
      this.scene.remove(this.entities[i].root);
      this.entities[i].dispose();
    }
    this.entities.length = 0;

    this.pools.dispose();
    this.debug.dispose();
    this.optics.dispose();
    this.rig.dispose();
    this.rifleMats.dispose();
    this.floorGeo.dispose();
    this.floorMat.dispose();
    this.gridTex.dispose();
    this.laserDotGeo.dispose();
    this.laserDotMat.dispose();
    this.audio.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
