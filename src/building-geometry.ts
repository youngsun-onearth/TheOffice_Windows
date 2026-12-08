import {
  BoxGeometry, Color, Euler, Group, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial,
  MeshLambertMaterial, Quaternion, Vector3, type Material,
} from 'three';
import {desks, stations, workstation, type Point} from '../electron/layout';
import type {OfficeFloor} from '../electron/office-floors';
import type {Member} from './api';
import {buildAtrium, atriumCoordinates} from './building-atrium';

export const FLOOR_HEIGHT = 2.82;
export const FLOOR_BASE = 0.2;
const WIDTH = 12.8;
const DEPTH = 10.1;
export const loungePoint = atriumCoordinates(WIDTH, DEPTH).point;
const timber = '#a17b58';

export const floorY = (floor: number) => FLOOR_BASE + (floor - 1) * FLOOR_HEIGHT;

function planPoint({x, y}: Point) {
  return {x: (x - 550) / 88, z: (y - 575) / 106};
}

const buildingSeats = new Map(stations.map(station => {
  const {facing, keyboard} = workstation(station.seat);
  const {x, z} = planPoint(keyboard);
  const offset = {
    front: {x: 0, z: -.31}, back: {x: 0, z: .31},
    right: {x: -.31, z: 0}, left: {x: .31, z: 0},
  }[facing];
  return [station.seat, {
    standing: planPoint(station.point),
    seated: {x: x + offset.x, z: z + offset.z},
    facing,
  }] as const;
}));

export function buildingOccupants(floors: readonly OfficeFloor[], members: readonly Member[]) {
  const byDepartment = new Map(floors.flatMap(floor => floor.department ? [[floor.department.id, floor] as const] : []));
  return members.flatMap(member => {
    const floor = byDepartment.get(member.departmentId);
    const seat = buildingSeats.get(member.seat);
    return floor && seat && !member.archivedAt && !member.dismissed ? [{member, floor, seat}] : [];
  });
}

const palette = {
  concrete: '#bac5bf', lightStone: '#e1e4d7', darkMetal: '#34494c', frame: '#557174',
  lobby: '#d0dbd8', floor: '#d1be9c', top: '#b3cabd', carpet: '#6c8d83',
  accent: '#c18c5e', wood: timber, darkWood: '#68503b', desktop: '#b38d68',
  monitor: '#34474b', screen: '#86aca3', lightScreen: '#b0dac4',
  cabinet: '#596a58', pavement: '#becac5', ground: '#a3b5ad', planter: '#788d83',
  foliage: '#588271', lightLeaf: '#799d80', light: '#fff2c6', solar: '#486c76',
} as const;

type Finish = keyof typeof palette | 'glass';

export function buildArchitecture(floors: readonly OfficeFloor[]) {
  const group = new Group();
  const geometry = new BoxGeometry();
  const boxes = new Map<Finish, Matrix4[]>();
  const position = new Vector3(), scale = new Vector3(), rotation = new Quaternion(), euler = new Euler();
  const box = (finish: Finish, x: number, y: number, z: number, w: number, h: number, d: number, angle = 0) => {
    const transforms = boxes.get(finish) ?? [];
    transforms.push(new Matrix4().compose(position.set(x, y, z), rotation.setFromEuler(euler.set(0, angle, 0)), scale.set(w, h, d)));
    boxes.set(finish, transforms);
  };

  function facade(y: number, lounge: boolean) {
    const faces = [
      {angle: 0, width: WIDTH, edge: DEPTH / 2, bays: 6},
      {angle: Math.PI / 2, width: DEPTH, edge: WIDTH / 2, bays: 5},
      {angle: Math.PI, width: WIDTH, edge: DEPTH / 2, bays: 6},
      {angle: -Math.PI / 2, width: DEPTH, edge: WIDTH / 2, bays: 5},
    ];
    for (const {angle, width, edge, bays} of faces) {
      const plane = (finish: Finish, u: number, height: number, w: number, h: number, d: number, inset = 0) => {
        const v = edge + inset;
        box(finish, Math.cos(angle) * u + Math.sin(angle) * v, y + height,
          -Math.sin(angle) * u + Math.cos(angle) * v, w, h, d, angle);
      };
      const bay = width / bays;
      for (let index = 0; index <= bays; index++) {
        const edgePost = index === 0 || index === bays;
        plane(edgePost ? 'darkMetal' : 'frame', index * bay - width / 2, 1.41,
          edgePost ? 0.24 : 0.095, FLOOR_HEIGHT - 0.23, 0.18);
      }
      const bottom = lounge ? 0.24 : 0.48;
      plane('concrete', 0, bottom / 2, width, bottom, 0.21);
      plane('lightStone', 0, 2.63, width + 0.06, 0.19, 0.28, 0.02);
      plane('frame', 0, bottom + 0.06, width, 0.08, 0.2);
      plane('glass', 0, (bottom + 2.51) / 2, width - 0.23, 2.51 - bottom, 0.035, 0.026);
      if (lounge && angle === 0) {
        for (const u of [-1.02, 0, 1.02]) plane('darkMetal', u, 1.16, 0.075, 2.15, 0.18, 0.1);
        plane('darkMetal', 0, 2.24, 2.1, 0.075, 0.18, 0.1);
        plane('glass', 0, 1.12, 1.96, 2.08, 0.025, 0.14);
        plane('concrete', 0, 2.39, 2.8, 0.13, 0.9, 0.49);
        plane('accent', 0, 1.1, 0.51, 0.057, 0.038, 0.22);
      }
    }
  }

  function office(y: number, top: boolean) {
    const workTables = [...desks, {x: 104, y: 455, w: 108, h: 78, seat: 9, executive: false}];
    for (const desk of workTables) {
      const {x, z} = planPoint({x: desk.x + desk.w / 2, y: desk.y + desk.h / 2});
      const w = desk.w / 88, d = desk.h / 106;
      box(desk.executive ? 'wood' : 'desktop', x, y + 0.87, z, w, 0.085, d);
      const leg = Math.max(w, d) * 0.41;
      const horizontal = w > d;
      for (const side of [-1, 1]) {
        box('darkWood', x + (horizontal ? side * leg : 0), y + 0.45, z + (horizontal ? 0 : side * leg),
          horizontal ? 0.11 : w * 0.51, 0.8, horizontal ? d * 0.51 : 0.11);
      }
      if (desk.seat === undefined) continue;
      const station = workstation(desk.seat);
      const monitor = planPoint(station.monitor), keyboard = planPoint(station.keyboard);
      const index = desk.seat;
      const turn = station.facing === 'right' || station.facing === 'left' ? Math.PI / 2 : 0;
      box('darkMetal', monitor.x, y + 1.02, monitor.z, 0.07, 0.21, 0.08);
      box('monitor', monitor.x, y + 1.2, monitor.z, 0.54, 0.3, 0.083, turn);
      box(index % 3 ? 'screen' : 'lightScreen', monitor.x, y + 1.214, monitor.z, 0.48, 0.235, 0.091, turn);
      box('monitor', keyboard.x, y + 0.936, keyboard.z, 0.29, 0.024, 0.1, turn);
    }
    for (const x of [-2.22, 2.27]) {
      box('carpet', x, y + 0.107, 1.46, 3.78, 0.018, 4.62);
      for (const z of [-1.55, 1.75, 3.95]) box('light', x, y + 2.544, z, 1.62, 0.075, 0.17);
    }
    for (const x of [-5.32, 5.32]) {
      box('cabinet', x, y + 0.65, -2.71, 0.69, 1.08, 1.36);
      box('wood', x, y + 1.22, -2.71, 0.78, 0.08, 1.46);
    }
    if (top) {
      box('wood', 4.14, y + 0.55, 2.68, 0.98, 0.92, 1.48);
      for (const row of [0.37, 0.66, 0.93]) box('accent', 4.14, y + row, 3.43, 0.45, 0.035, 0.03);
    }
    planter(-5.25, y, 2.94, 0.49);
    planter(5.25, y, 3.34, 0.49);
  }

  function planter(x: number, y: number, z: number, size: number) {
    box('planter', x, y + size * 0.18, z, size, size * 0.35, size);
    box('darkWood', x, y + size * 0.55, z, size * 0.1, size * 0.52, size * 0.13);
    box('foliage', x, y + size * 0.95, z, size * 0.78, size * 0.73, size * 0.75, 0.24);
    box('lightLeaf', x + size * 0.1, y + size * 1.3, z, size * 0.53, size * 0.31, size * 0.51, -0.19);
  }

  const atrium = buildAtrium(WIDTH, DEPTH);
  atrium.group.position.y = floorY(1);
  group.add(atrium.group);

  for (const floor of floors) {
    const y = floorY(floor.number);
    box('darkMetal', 0, y + 0.008, 0, WIDTH + 0.35, 0.16, DEPTH + 0.35);
    box(floor.kind === 'lounge' ? 'lobby' : floor.kind === 'venture' ? 'top' : 'floor', 0, y + 0.084, 0, WIDTH, 0.05, DEPTH);
    for (const x of [-4.74, 4.74]) for (const z of [-3.41, 3.41]) {
      box('lightStone', x, y + 1.38, z, 0.22, 2.57, 0.22);
    }
    facade(y, floor.kind === 'lounge');
    if (floor.department) office(y, floor.kind === 'venture');
  }

  const roof = floorY(floors.length + 1);
  box('darkMetal', 0, roof, 0, WIDTH + 0.5, 0.25, DEPTH + 0.45);
  box('concrete', 0, roof + 0.15, 0, WIDTH, 0.14, DEPTH);
  for (const z of [-DEPTH / 2, DEPTH / 2]) box('frame', 0, roof + 0.42, z, WIDTH, 0.47, 0.16);
  for (const x of [-WIDTH / 2, WIDTH / 2]) box('frame', x, roof + 0.42, 0, 0.16, 0.47, DEPTH);
  box('darkMetal', -2.05, roof + 0.55, -1.87, 2.65, 0.81, 2.16);
  box('lightStone', -2.05, roof + 0.99, -1.87, 2.83, 0.13, 2.32);
  for (const x of [0.9, 2.58, 4.26]) {
    box('frame', x, roof + 0.36, -0.75, 1.42, 0.26, 2.05);
    box('solar', x, roof + 0.52, -0.75, 1.54, 0.07, 2.14);
    box('lightStone', x, roof + 0.56, -0.75, 0.027, 0.017, 2.14);
  }
  for (const x of [-4.8, -3.22, 3.15, 4.8]) planter(x, roof + 0.22, 3.84, 0.52);

  box('ground', 0, -0.44, 0, WIDTH + 4.8, 0.54, DEPTH + 4.75);
  box('pavement', 0, -0.19, 0, WIDTH + 4.7, 0.14, DEPTH + 4.65);
  box('lightStone', 0, -0.025, DEPTH / 2 + 0.66, 4.25, 0.17, 1.34);
  box('concrete', 0, -0.055, DEPTH / 2 + 1.37, 4.6, 0.105, 0.56);
  for (const x of [-7.38, 7.38]) for (const z of [-3.58, 3.55]) planter(x, -0.12, z, 1.14);
  for (const z of [-5.8, 6.37]) for (const x of [-5.63, 5.63]) {
    box('planter', x, -0.092, z, 1.96, 0.105, 0.75);
    box('foliage', x, -0.013, z, 1.88, 0.091, 0.69);
  }

  const materials: Material[] = [];
  for (const [finish, transforms] of boxes) {
    const material = finish === 'glass'
      ? new MeshBasicMaterial({color: '#8ed2c6', transparent: true, opacity: 0.072, depthWrite: false})
      : new MeshLambertMaterial({color: new Color(palette[finish])});
    const mesh = new InstancedMesh(geometry, material, transforms.length);
    transforms.forEach((matrix, index) => mesh.setMatrixAt(index, matrix));
    mesh.instanceMatrix.needsUpdate = true;
    if (finish === 'glass') mesh.renderOrder = 4;
    group.add(mesh);
    materials.push(material);
  }
  const targetGeometry = new BoxGeometry(WIDTH, FLOOR_HEIGHT, DEPTH);
  const targetMaterial = new MeshBasicMaterial();
  const floorTargets = floors.map(floor => {
    const mesh = new Mesh(targetGeometry, targetMaterial);
    mesh.position.y = floorY(floor.number) + FLOOR_HEIGHT / 2;
    mesh.updateMatrixWorld();
    return mesh;
  });

  return {
    group, floorTargets, loungeChair: atrium.chair,
    floorWidth: WIDTH, floorDepth: DEPTH, height: roof + 1.08, width: WIDTH + 4.8, depth: DEPTH + 4.75,
    dispose() {
      group.traverse(object => {
        if (object instanceof InstancedMesh) object.dispose();
      });
      atrium.dispose();
      geometry.dispose();
      targetGeometry.dispose();
      targetMaterial.dispose();
      for (const material of materials) material.dispose();
    },
  };
}
