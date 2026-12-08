import {
  BoxGeometry, BufferGeometry, CanvasTexture, CylinderGeometry, DoubleSide, ExtrudeGeometry,
  Group, InstancedMesh, LineBasicMaterial, LineSegments, Mesh, MeshBasicMaterial, MeshLambertMaterial, PlaneGeometry,
  Shape, SphereGeometry, SRGBColorSpace, Vector3, type Material,
} from 'three';
import { LOUNGE_GUARD_SEAT, loungeFurniture } from '../electron/lounge-choreography';
import type { Point } from '../electron/layout';
import { atriumPlan, benchPlan } from './atrium-design';

export function atriumCoordinates(width: number, depth: number) {
  const {left, width: planWidth, floorTop, floorEnd} = atriumPlan;
  const scaleX = (width - .28) / planWidth;
  const scaleZ = (depth - .28) / (floorEnd - floorTop);
  return {
    scaleX, scaleZ,
    point: ({x, y}: Point) => ({
      x: (x - left - planWidth / 2) * scaleX,
      z: (y - (floorTop + floorEnd) / 2) * scaleZ,
    }),
  };
}

const rugTop = .369;
const stepTop = (index: number) => .17 + index * .059;

export function atriumFloorHeight(location: Point) {
  const {centre, foreshortening, rug, steps} = atriumPlan;
  const distance = Math.hypot(location.x - centre.x, (location.y - centre.y) / foreshortening);
  if (distance <= rug.radius) return rugTop;
  for (let index = steps.length - 1; index >= 0; index--) {
    if (distance <= steps[index].radius) return stepTop(index);
  }
  return .112;
}

export function buildAtrium(width: number, depth: number) {
  const group = new Group();
  group.name = 'company-lounge-atrium';
  const geometries = new Set<BufferGeometry>();
  const materials = new Map<string, Material>();
  const textures: CanvasTexture[] = [];
  const {point, scaleX, scaleZ} = atriumCoordinates(width, depth);
  const {centre, foreshortening, leather, marble, lamps, rug, skylight, steps} = atriumPlan;
  const origin = point(centre);
  const unit = new BoxGeometry();
  const column = new CylinderGeometry(1, 1, 1, 64);
  const leaf = new SphereGeometry(1, 6, 4);
  const pot = new CylinderGeometry(1, .78, 1, 12);

  function material(color: string, lit = true) {
    const key = `${lit}:${color}`;
    let existing = materials.get(key);
    if (!existing) {
      existing = lit ? new MeshLambertMaterial({color}) : new MeshBasicMaterial({color});
      materials.set(key, existing);
    }
    return existing;
  }

  function mesh(parent: Group, geometry: BufferGeometry, color: string, x: number, y: number, z: number, w = 1, h = 1, d = 1, lit = true) {
    const object = new Mesh(geometry, material(color, lit));
    object.position.set(x, y, z);
    object.scale.set(w, h, d);
    parent.add(object);
    geometries.add(geometry);
    return object;
  }

  const box = (color: string, x: number, y: number, z: number, w: number, h: number, d: number) =>
    mesh(group, unit, color, x, y, z, w, h, d);
  const disk = (color: string, x: number, y: number, z: number, rx: number, height: number, rz: number, lit = true) =>
    mesh(group, column, color, x, y, z, rx, height, rz, lit);

  function lines(name: string, color: string, points: Vector3[]) {
    const geometry = new BufferGeometry().setFromPoints(points);
    const finish = new LineBasicMaterial({color});
    geometries.add(geometry);
    materials.set(name, finish);
    group.add(new LineSegments(geometry, finish));
  }

  // The same four stone rings and rug as the lounge page, with beveled-looking
  // light edges and the radial joints carried into the floor plane.
  const joints: Vector3[] = [];
  for (let index = 0; index < 28; index++) {
    const angle = index * Math.PI / 14;
    const dx = Math.cos(angle) * scaleX, dz = Math.sin(angle) * scaleZ * foreshortening;
    const length = Math.min(
      ((dx >= 0 ? width * .49 : -width * .49) - origin.x) / dx,
      ((dz >= 0 ? depth * .49 : -depth * .49) - origin.z) / dz,
    );
    if (Number.isFinite(length) && length > steps[0].radius) {
      joints.push(new Vector3(origin.x + dx * steps[0].radius, .115, origin.z + dz * steps[0].radius),
        new Vector3(origin.x + dx * length, .115, origin.z + dz * length));
    }
    for (const [step, {radius}] of steps.entries()) {
      const inner = steps[step + 1]?.radius ?? rug.radius;
      const y = stepTop(step) + .007;
      joints.push(new Vector3(origin.x + dx * inner, y, origin.z + dz * inner),
        new Vector3(origin.x + dx * radius, y, origin.z + dz * radius));
    }
  }
  steps.forEach(({radius, color}, index) => {
    const top = stepTop(index);
    disk('#899999', origin.x, top - .033, origin.z, radius * scaleX, .066, radius * scaleZ * foreshortening);
    disk('#edf1e9', origin.x, top - .014, origin.z, (radius - 1) * scaleX, .025, (radius - 1) * scaleZ * foreshortening);
    disk(color, origin.x, top - .007, origin.z, (radius - 5) * scaleX, .014, (radius - 5) * scaleZ * foreshortening);
  });
  lines('radial floor joints', '#859797', joints);
  disk('#bdc5a4', origin.x, rugTop - .016, origin.z, rug.radius * scaleX, .032, rug.radius * scaleZ * foreshortening);
  disk(rug.color, origin.x, rugTop + .002, origin.z, (rug.radius - 6) * scaleX, .009, (rug.radius - 6) * scaleZ * foreshortening);

  for (const bounds of loungeFurniture.filter(item => item.id.startsWith('sofa-'))) {
    const east = bounds.id === 'sofa-east';
    const benchPoint = (t: number, offset: number) => point({
      x: east ? bounds.x + bounds.w - benchPlan.x(t) - offset : bounds.x + benchPlan.x(t) + offset,
      y: bounds.y + benchPlan.y(t),
    });
    function upholstered(color: string, y: number, height: number, outer: number, inner: number, from = 0, to = 1) {
      const ticks = Array.from({length: 13}, (_, i) => from + i * (to - from) / 12);
      const outline = [...ticks.map(t => benchPoint(t, outer)), ...ticks.reverse().map(t => benchPoint(t, inner))];
      const shape = new Shape();
      outline.forEach(({x, z}, i) => i ? shape.lineTo(x, -z) : shape.moveTo(x, -z));
      shape.closePath();
      const geometry = new ExtrudeGeometry(shape, {depth: height, bevelSegments: 1, bevelSize: .025, bevelThickness: .025, steps: 1});
      mesh(group, geometry, color, 0, y, 0).rotation.x = -Math.PI / 2;
    }
    upholstered(leather.edge, rugTop + .06, .12, -17, 17);
    upholstered(leather.dark, rugTop + .16, .18, -18, 18);
    upholstered(leather.mid, rugTop + .27, .33, -21, -8);
    upholstered(leather.piping, rugTop + .596, .02, -20, -18);
    for (const t of benchPlan.cushions) {
      upholstered(leather.mid, rugTop + .31, .085, -7, 19, Math.max(0, t - .113), Math.min(1, t + .113));
    }
  }

  const table = loungeFurniture.find(item => item.id === 'table')!;
  const tableCentre = point({x: table.x + table.w * .5, y: table.y + table.h * .39});
  disk(marble.dark, tableCentre.x, rugTop + .18, tableCentre.z, .78, .36, .41);
  const top = rugTop + .49;
  disk('#191f25', tableCentre.x, top - .055, tableCentre.z, table.w * .49 * scaleX, .11, table.h * .4 * scaleZ);
  disk(marble.mid, tableCentre.x, top, tableCentre.z, table.w * .482 * scaleX, .025, table.h * .392 * scaleZ);
  const veins = [
    [[38,25],[63,34],[95,36],[132,53],[154,57]],
    [[106,41],[135,29],[159,31],[180,22]],
    [[125,67],[135,77],[164,81]],
    [[32,57],[57,49],[78,52]],
  ];
  lines('marble veins', '#858d8c', veins.flatMap(vein => vein.slice(1).flatMap((p, i) => [vein[i], p].map(([x, y]) => {
    const world = point({x: table.x + x, y: table.y + y});
    return new Vector3(world.x, top + .017, world.z);
  }))));

  function sign(label: string, subtitle: string | undefined, w: number, h: number, dark: boolean) {
    const canvas = document.createElement('canvas');
    canvas.width = 384;
    canvas.height = subtitle ? 128 : 78;
    const paint = canvas.getContext('2d')!;
    paint.fillStyle = dark ? '#25383b' : '#e9eeee';
    paint.fillRect(0, 0, canvas.width, canvas.height);
    paint.strokeStyle = dark ? '#a4b8b9' : '#a2b2b6';
    paint.lineWidth = 8;
    paint.strokeRect(4, 4, canvas.width - 8, canvas.height - 8);
    paint.fillStyle = dark ? '#f6fbfb' : '#263c40';
    paint.textAlign = 'center';
    paint.textBaseline = 'middle';
    paint.font = 'bold 40px system-ui';
    paint.fillText(label, 192, subtitle ? 48 : 41);
    if (subtitle) {
      paint.fillStyle = '#c0d5cf';
      paint.font = '26px system-ui';
      paint.fillText(subtitle, 192, 95);
    }
    const texture = new CanvasTexture(canvas);
    texture.colorSpace = SRGBColorSpace;
    textures.push(texture);
    const material = new MeshBasicMaterial({map: texture, side: DoubleSide, toneMapped: false});
    const geometry = new PlaneGeometry(w, h);
    materials.set(label, material);
    geometries.add(geometry);
    const panel = new Mesh(geometry, material);
    group.add(panel);
    return panel;
  }
  const memo = sign('통합 메모장', undefined, .85, .26, false);
  memo.position.set(tableCentre.x - .3, top + .037, tableCentre.z);
  memo.rotation.set(-Math.PI / 2, 0, .16);

  const desk = loungeFurniture.find(item => item.id === 'desk')!;
  const desktop = point({x: desk.x + desk.w / 2, y: desk.y + desk.h / 2});
  box('#b7c7ce', desktop.x, .86, desktop.z, desk.w * scaleX, .12, desk.h * scaleZ);
  for (const sign of [-1, 1]) {
    box('#52636b', desktop.x + sign * desk.w * scaleX * .46, .46, desktop.z, .09, .71, desk.h * scaleZ * .89);
  }
  box('#52636b', desktop.x, .965, desktop.z - .17, .14, .12, .16);
  box('#263e48', desktop.x, 1.17, desktop.z - .2, .66, .35, .09);
  box('#395e65', desktop.x, 1.17, desktop.z - .15, .56, .26, .032);
  for (const [index, w] of [.3,.41,.35,.22].entries()) box('#98b8af', desktop.x + (w - .47) / 2, 1.252 - index * .048, desktop.z - .13, w, .013, .01);
  box('#44555b', desktop.x, .934, desktop.z + .29, .37, .025, .13);
  box('#ecefed', desktop.x - .81, .934, desktop.z + .3, .21, .025, .26);
  box('#ba5b47', desktop.x - .81, .951, desktop.z + .29, .16, .011, .16);

  const chair = new Group();
  const chairAt = point(LOUNGE_GUARD_SEAT);
  mesh(chair, unit, '#4f5860', chairAt.x, .43, chairAt.z, .4, .15, .38);
  mesh(chair, unit, '#65737a', chairAt.x, .64, chairAt.z + .14, .41, .33, .1);
  mesh(chair, unit, '#39464b', chairAt.x, .25, chairAt.z, .1, .25, .1);
  mesh(chair, unit, '#39464b', chairAt.x, .14, chairAt.z, .39, .065, .28);
  group.add(chair);

  for (const piece of loungeFurniture) {
    const at = point({x: piece.x + piece.w / 2, y: piece.y + piece.h / 2});
    if (piece.id.startsWith('plant-')) {
      mesh(group, pot, '#afc2c8', at.x, .25, at.z, .21, .28, .21);
      for (let index = 0; index < 7; index++) {
        const a = index * Math.PI * 2 / 7;
        const stem = mesh(group, leaf, index % 2 ? '#467e68' : '#629381',
          at.x + Math.sin(a) * .17, .62 + index % 3 * .07, at.z + Math.cos(a) * .16, .088, .34, .112);
        stem.rotation.set(.46 * Math.cos(a), a, -.5 * Math.sin(a));
      }
    }
    if (piece.id === 'cabinet') {
      box('#64747c', at.x, .67, at.z, .49, 1.11, .64);
      for (let row = 0; row < 3; row++) {
        box('#a5b6bd', at.x, .31 + row * .35, at.z + .327, .41, .28, .035);
        box('#e9f3f3', at.x, .35 + row * .35, at.z + .354, .19, .036, .025);
      }
    }
  }

  const ceiling = point({x: skylight.x, y: centre.y});
  const drum = skylight.drumRadius * scaleX;
  const glass = skylight.glassRadius * scaleX;
  const ceilingBase = 2.22;
  disk(skylight.rim, ceiling.x, ceilingBase + .16, ceiling.z, drum, .17, drum * .74);
  disk(skylight.drum, ceiling.x, ceilingBase + .04, ceiling.z, drum * .963, .08, drum * .709);
  disk('#ebf1ec', ceiling.x, ceilingBase - .033, ceiling.z, glass + .16, .085, glass * .74 + .12, false);
  disk(skylight.glass, ceiling.x, ceilingBase - .087, ceiling.z, glass, .056, glass * .74, false);
  for (let i = 0; i < 40; i++) {
    const angle = Math.PI * i / 20;
    const seam = box('#58656b', ceiling.x + Math.cos(angle) * drum * .92, ceilingBase - .008,
      ceiling.z + Math.sin(angle) * drum * .678, .21, .017, .021);
    seam.rotation.y = -angle;
  }
  const back = point({x: 320, y: atriumPlan.floorTop + 12});
  const board = sign('완료 업무', '전 부서', 2.13, .69, true);
  board.position.set(back.x, 1.61, back.z);
  box('#495a60', back.x, 1.61, back.z - .04, 2.21, .75, .07);

  for (const x of lamps) {
    const at = point({x, y: atriumPlan.floorTop + 24});
    box('#46555a', at.x, .17, at.z, .31, .105, .28);
    box('#46555a', at.x, .85, at.z, .044, 1.31, .044);
    mesh(group, pot, '#d95644', at.x, 1.57, at.z, .15, .23, .15).rotateX(Math.PI);
    disk('#fff1cd', at.x, 1.448, at.z, .144, .021, .144, false);
  }

  // Batch copies that share the same static geometry and finish in the atrium.
  const batches = new Map<BufferGeometry, Map<Material, Mesh[]>>();
  for (const child of group.children) {
    if (!(child instanceof Mesh) || Array.isArray(child.material)) continue;
    const variants = batches.get(child.geometry) ?? new Map<Material, Mesh[]>();
    const copies = variants.get(child.material) ?? [];
    copies.push(child);
    variants.set(child.material, copies);
    batches.set(child.geometry, variants);
  }
  for (const [geometry, variants] of batches) for (const [finish, copies] of variants) {
    if (copies.length < 3) continue;
    const batch = new InstancedMesh(geometry, finish, copies.length);
    copies.forEach((copy, index) => {
      copy.updateMatrix();
      batch.setMatrixAt(index, copy.matrix);
    });
    batch.instanceMatrix.needsUpdate = true;
    group.remove(...copies);
    group.add(batch);
  }

  return {
    group, chair,
    dispose() {
      geometries.forEach(geometry => geometry.dispose());
      materials.forEach(finish => finish.dispose());
      textures.forEach(texture => texture.dispose());
    },
  };
}
