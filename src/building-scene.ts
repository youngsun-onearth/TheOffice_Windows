import {
  Color, DirectionalLight, HemisphereLight, NearestFilter, OrthographicCamera,
  Raycaster, Scene, Sprite, SpriteMaterial, SRGBColorSpace, TextureLoader,
  Vector2, Vector3, WebGLRenderer, type Texture,
} from 'three';
import atlasUrl from '../assets/characters/runtime/office-building-cast.webp?inline';
import {appearanceFor} from '../electron/appearance';
import {castCharacter} from '../electron/cast';
import type {WorkFacing} from '../electron/layout';
import type {OfficeFloor} from '../electron/office-floors';
import {workHealth} from '../electron/progress';
import type {LoungeGuard, Member} from './api';
import {loungeAtDesk} from '../electron/lounge-choreography';
import type {FloorProjection} from './building-floor-layout';
import {atriumFloorHeight} from './building-atrium';
import {buildArchitecture, buildingOccupants, floorY, FLOOR_HEIGHT, loungePoint} from './building-geometry';

const TAU = 2 * Math.PI;
const defaultYaw = 4.07;
const defaultPitch = 0.14;
const frameOrder = ['front', 'back', 'right', 'left'] as const;
const turnOrder: WorkFacing[] = ['front', 'left', 'back', 'right'];

export function buildingMemberSeated(member: Member) {
  return !member.journey && !member.ventureMeetingId && workHealth(member).active;
}

export function buildingMemberTyping(member: Member, now = Date.now()) {
  return buildingMemberSeated(member) && !member.progress?.connecting && workHealth(member, now).level === 'normal';
}

interface PersonSprite {
  member: Member;
  typing: boolean;
  floor: OfficeFloor;
  facing: WorkFacing;
  character: number;
  sprite: Sprite;
}

export interface BuildingHit {
  floor: OfficeFloor;
  member?: Member;
}

export function createBuildingScene(
  host: HTMLDivElement, onReady: () => void, onFailure: () => void, onProjection: (layout: FloorProjection) => void,
) {
  const renderer = new WebGLRenderer({antialias: true, powerPreference: 'low-power'});
  const canvas = renderer.domElement;
  canvas.className = 'building-canvas';
  canvas.setAttribute('aria-hidden', 'true');
  host.appendChild(canvas);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));

  const scene = new Scene();
  scene.background = new Color('#e1ebe8');
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0.1, 500);
  scene.add(new HemisphereLight('#f5fbff', '#a8a091', 2.04));
  const sunlight = new DirectionalLight('#fff3d8', 1.63);
  sunlight.position.set(-12, 22, 10);
  scene.add(sunlight);

  const workers = new Map<string, PersonSprite>();
  const tiles = new Map<number, Texture>();
  const ray = new Raycaster();
  const point = new Vector2();
  const projected = new Vector3();
  const guard = new Sprite(new SpriteMaterial({alphaTest: .09, transparent: true, toneMapped: false}));
  guard.center.set(.5, .056);
  guard.scale.set(1.27, 1.64, 1);
  guard.renderOrder = 2;
  guard.visible = false;
  scene.add(guard);
  let guardInfo: LoungeGuard | undefined;
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let floors: readonly OfficeFloor[] = [];
  let architecture: ReturnType<typeof buildArchitecture> | undefined;
  let geometryKey = '';
  let projectionDirty = true;
  let ready = false, disposed = false;
  let yaw = defaultYaw, pitch = defaultPitch;
  let viewportWidth = 0, viewportHeight = 0;
  let beat = 0, frame = 0;
  let ticker: number | undefined;

  function tile(index: number) {
    let map = tiles.get(index);
    if (map) return map;
    // The atlas is twelve columns by thirty-six rows, nine poses per cast member.
    map = atlas.clone();
    map.repeat.set(1 / 12, 1 / 36);
    map.offset.set((index % 12) / 12, 1 - (Math.floor(index / 12) + 1) / 36);
    map.needsUpdate = true;
    tiles.set(index, map);
    return map;
  }

  function applyFrame(sprite: Sprite, index: number) {
    if (!ready) return;
    const image = tile(index);
    if (sprite.material.map === image) return;
    if (!sprite.material.map) sprite.material.needsUpdate = true;
    sprite.material.map = image;
  }

  function seatedFrame(character: number, facing: WorkFacing, frame: number) {
    const viewQuarter = Math.round(yaw / (Math.PI / 2));
    const viewedFacing = turnOrder[(turnOrder.indexOf(facing) + viewQuarter) % 4];
    return character * 9 + 1 + frameOrder.indexOf(viewedFacing) * 2 + frame;
  }

  function pose(worker: PersonSprite) {
    const seated = buildingMemberSeated(worker.member);
    const animated = worker.typing && !reducedMotion.matches;
    const frame = animated ? (beat + worker.member.seat + worker.floor.number) % 2 : 0;
    const index = seated ? seatedFrame(worker.character, worker.facing, frame) : worker.character * 9;
    applyFrame(worker.sprite, index);
    // Make the two actual keying poses legible even in the smallest office windows.
    worker.sprite.material.rotation = animated && frame ? .026 : 0;
    worker.sprite.visible = ready;
  }

  function poseGuard() {
    guard.visible = ready && !!guardInfo;
    if (!guardInfo) return;
    const cast = castCharacter(guardInfo.appearance);
    const character = cast.sheet * 8 + cast.column;
    const seated = loungeAtDesk(guardInfo.location);
    const at = loungePoint(guardInfo.location);
    guard.position.set(at.x, floorY(1) + atriumFloorHeight(guardInfo.location) + .006, at.z);
    applyFrame(guard, seated ? seatedFrame(character, 'back', 0) : character * 9);
  }

  function projectFloorEdges(width: number, height: number) {
    if (!architecture) return;
    let edgeX = 0, edgeZ = 0, right = -Infinity;
    for (const x of [-architecture.floorWidth / 2, architecture.floorWidth / 2]) {
      for (const z of [-architecture.floorDepth / 2, architecture.floorDepth / 2]) {
        projected.set(x, 0, z).project(camera);
        if (projected.x <= right) continue;
        edgeX = x;
        edgeZ = z;
        right = projected.x;
      }
    }
    onProjection({width, height, floors: floors.map(({number}) => {
      projected.set(edgeX, floorY(number) + FLOOR_HEIGHT * .55, edgeZ).project(camera);
      return {number, x: (projected.x + 1) * width / 2, y: (1 - projected.y) * height / 2};
    })});
  }

  function draw() {
    frame = 0;
    if (!architecture || disposed) return;
    const {width, height} = host.getBoundingClientRect();
    if (width <= 0 || height <= 0) return;
    if (width !== viewportWidth || height !== viewportHeight) {
      renderer.setSize(width, height, false);
      viewportWidth = width;
      viewportHeight = height;
      projectionDirty = true;
    }
    const aspect = width / height;
    const projectedWidth = Math.abs(Math.cos(yaw)) * architecture.width + Math.abs(Math.sin(yaw)) * architecture.depth;
    const projectedDepth = Math.abs(Math.sin(yaw)) * architecture.width + Math.abs(Math.cos(yaw)) * architecture.depth;
    const projectedHeight = Math.cos(pitch) * (architecture.height + 0.6) + Math.abs(Math.sin(pitch)) * projectedDepth;
    const viewHeight = Math.max(projectedHeight * 1.09, projectedWidth * 1.12 / aspect);
    camera.left = -viewHeight * aspect / 2;
    camera.right = viewHeight * aspect / 2;
    camera.top = viewHeight / 2;
    camera.bottom = -viewHeight / 2;
    const radius = Math.max(30, architecture.height + 14);
    const middle = (architecture.height - 0.5) / 2;
    camera.position.set(Math.sin(yaw) * Math.cos(pitch) * radius, middle + Math.sin(pitch) * radius, Math.cos(yaw) * Math.cos(pitch) * radius);
    camera.far = radius * 3;
    camera.lookAt(0, middle, 0);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    const now = Date.now();
    for (const worker of workers.values()) {
      worker.typing = buildingMemberTyping(worker.member, now);
      pose(worker);
    }
    poseGuard();
    renderer.render(scene, camera);
    if (projectionDirty) {
      projectionDirty = false;
      projectFloorEdges(width, height);
    }
    refreshTicker();
    canvas.dataset.yaw = yaw.toFixed(4);
  }

  function render() {
    if (!frame && !disposed) frame = requestAnimationFrame(draw);
  }

  function refreshTicker() {
    const animate = ready && !reducedMotion.matches && [...workers.values()].some(worker => buildingMemberTyping(worker.member));
    if (animate && ticker === undefined) ticker = window.setInterval(() => { beat++; render(); }, 220);
    else if (!animate && ticker !== undefined) { clearInterval(ticker); ticker = undefined; }
  }

  const atlas = new TextureLoader().load(atlasUrl, () => {
    if (disposed) return;
    ready = true;
    refreshTicker();
    render();
    onReady();
  }, undefined, () => { if (!disposed) onFailure(); });
  atlas.colorSpace = SRGBColorSpace;
  atlas.magFilter = NearestFilter;
  atlas.minFilter = NearestFilter;
  atlas.generateMipmaps = false;

  function update(nextFloors: readonly OfficeFloor[], members: readonly Member[], newGuard?: LoungeGuard) {
    floors = nextFloors;
    let needsRender = false;
    const nextKey = floors.map(floor => [floor.kind, floor.department?.id].join(':')).join('|');
    if (nextKey !== geometryKey) {
      if (architecture) {
        scene.remove(architecture.group);
        architecture.dispose();
      }
      architecture = buildArchitecture(floors);
      geometryKey = nextKey;
      projectionDirty = true;
      needsRender = true;
      scene.add(architecture.group);
    }

    if (newGuard && (!guardInfo || newGuard.location.x !== guardInfo.location.x || newGuard.location.y !== guardInfo.location.y ||
        newGuard.appearance.gender !== guardInfo.appearance.gender || newGuard.appearance.style !== guardInfo.appearance.style)) needsRender = true;
    if (!newGuard && guardInfo) needsRender = true;
    guardInfo = newGuard;
    architecture!.loungeChair.visible = !newGuard || !loungeAtDesk(newGuard.location);

    const present = new Set<string>();
    for (const {member, floor, seat} of buildingOccupants(floors, members)) {
      present.add(member.id);
      let worker = workers.get(member.id);
      if (!worker) {
        const sprite = new Sprite(new SpriteMaterial({alphaTest: 0.09, transparent: true, toneMapped: false}));
        sprite.center.set(0.5, 0.056);
        sprite.scale.set(1.27, 1.64, 1);
        sprite.renderOrder = 2;
        scene.add(sprite);
        worker = {sprite, member, floor, facing: seat.facing, character: 0, typing: false};
        workers.set(member.id, worker);
        needsRender = true;
      }
      const cast = castCharacter(member.appearance ?? appearanceFor(member.color));
      const character = cast.sheet * 8 + cast.column;
      const y = floorY(floor.number) + 0.118;
      const seatPoint = buildingMemberSeated(member) ? seat.seated : seat.standing;
      const position = worker.sprite.position;
      if (position.x !== seatPoint.x || position.y !== y || position.z !== seatPoint.z ||
          worker.character !== character || worker.facing !== seat.facing ||
          worker.typing !== buildingMemberTyping(member) ||
          buildingMemberSeated(worker.member) !== buildingMemberSeated(member)) {
        position.set(seatPoint.x, y, seatPoint.z);
        needsRender = true;
      }
      worker.member = member;
      worker.floor = floor;
      worker.facing = seat.facing;
      worker.character = character;
      worker.sprite.name = member.name;
    }
    for (const [id, worker] of workers) {
      if (present.has(id)) continue;
      scene.remove(worker.sprite);
      worker.sprite.material.dispose();
      workers.delete(id);
      needsRender = true;
    }
    refreshTicker();
    if (needsRender) render();
  }

  function pick(clientX: number, clientY: number): BuildingHit | undefined {
    if (!architecture) return;
    const bounds = canvas.getBoundingClientRect();
    point.set((clientX - bounds.left) / bounds.width * 2 - 1, 1 - (clientY - bounds.top) / bounds.height * 2);
    ray.setFromCamera(point, camera);
    const entry = ray.intersectObjects(architecture.floorTargets, false)[0];
    if (!entry) return;
    const floor = floors[architecture.floorTargets.indexOf(entry.object as typeof architecture.floorTargets[number])];
    if (!ready) return {floor};
    const candidates = [...workers.values()].filter(worker => worker.floor.number === floor.number);
    const actor = ray.intersectObjects(candidates.map(worker => worker.sprite), false)[0];
    return {floor, member: candidates.find(worker => worker.sprite === actor?.object)?.member};
  }

  const resize = new ResizeObserver(render);
  resize.observe(host);
  function motionChanged() { refreshTicker(); render(); }
  function contextLost(event: Event) { event.preventDefault(); onFailure(); }
  reducedMotion.addEventListener('change', motionChanged);
  canvas.addEventListener('webglcontextlost', contextLost);

  return {
    update, pick,
    rotate(horizontal: number, vertical: number) {
      yaw = ((yaw + horizontal) % TAU + TAU) % TAU;
      pitch = Math.max(-0.14, Math.min(0.59, pitch + vertical));
      projectionDirty = true;
      render();
    },
    reset() {
      yaw = defaultYaw;
      pitch = defaultPitch;
      projectionDirty = true;
      render();
    },
    dispose() {
      disposed = true;
      cancelAnimationFrame(frame);
      clearInterval(ticker);
      resize.disconnect();
      reducedMotion.removeEventListener('change', motionChanged);
      canvas.removeEventListener('webglcontextlost', contextLost);
      architecture?.dispose();
      for (const worker of workers.values()) worker.sprite.material.dispose();
      guard.material.dispose();
      for (const texture of tiles.values()) texture.dispose();
      atlas.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      canvas.remove();
    },
  };
}
