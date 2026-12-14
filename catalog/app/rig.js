import * as THREE from 'three';
import { GLTFLoader } from './vendor/three-addons/GLTFLoader.js';

export const PARTS = '../../kits/parts/';
export const WORK = '../../kits/workfiles/';
export const BASE = `${WORK}kay-adventurers/knight.glb`;
export const HEAD_SLOTS = ['face', 'hair', 'eyes', 'brows', 'nose', 'ears', 'lower-face', 'paint', 'liner', 'headwear'];
export const MULTI_SLOTS = ['liner', 'headwear', 'chest', 'waist', 'back'];
export const REQUIRED_SLOTS = ['face', 'torso', 'arms', 'legs'];

const loader = new GLTFLoader();
const cache = new Map();
export function load(url) {
  if (!cache.has(url)) cache.set(url, loader.loadAsync(url));
  return cache.get(url);
}

export async function library() {
  const m = await (await fetch(`${PARTS}parts.json`)).json();
  const options = {};
  for (const slot of m.slots) options[slot] = [];
  for (const p of m.parts) {
    options[p.slot].push({ id: p.id, slot: p.slot, label: p.id.slice(p.slot.length + 1), url: `${PARTS}${p.id}.glb`, users: p.users, tris: p.tris, recolourOf: p.recolourOf, style: p.style, fits: p.fits && Object.fromEntries(Object.entries(p.fits).map(([face, file]) => [face, `${PARTS}${file}.glb`])), catalogue: false });
  }
  for (const w of m.wearables) {
    options[w.slot].push({ id: w.id, slot: w.slot, label: w.id.split('/')[1], url: `${WORK}${w.id}.glb`, users: w.users, fit: w.fit, catalogue: true });
  }
  const slots = m.slots.filter((s) => options[s].length);
  const byId = new Map(slots.flatMap((s) => options[s].map((o) => [o.id, o])));
  const characters = [];
  for (const o of byId.values()) for (const u of o.users) if (!characters.includes(u)) characters.push(u);
  const preset = (name) => {
    if (name === 'plain') return Object.fromEntries(Object.entries(m.presets.plain).map(([s, id]) => [s, [id]]));
    const sel = {};
    for (const o of byId.values()) if (o.users.includes(name)) (sel[o.slot] ??= []).push(o.id);
    return sel;
  };
  return { slots, options, byId, characters, preset };
}

function pieces(gltf) {
  if (gltf.userData.pieces) return gltf.userData.pieces;
  gltf.scene.updateMatrixWorld(true);
  const skinned = [];
  const attached = [];
  const loose = [];
  gltf.scene.traverse((o) => {
    if (o.isSkinnedMesh) skinned.push({ mesh: o, bones: o.skeleton.bones.slice(), inverses: o.skeleton.boneInverses });
    else if (o.isMesh && (o.parent?.isBone || /^(head|chest|hips|hand\.[lr]|handslot\.[lr])$/.test(o.parent?.name))) attached.push({ mesh: o, bone: o.parent.name });
    else if (o.isMesh) loose.push({ mesh: o, matrix: o.matrixWorld.clone() });
  });
  for (const s of skinned) s.mesh.frustumCulled = false;
  gltf.userData.pieces = { skinned, attached, loose };
  return gltf.userData.pieces;
}

export function rig(gltf) {
  const bones = {};
  const rest = {};
  gltf.scene.updateMatrixWorld(true);
  gltf.scene.traverse((o) => {
    if (o.isBone) { bones[o.name] = o; rest[o.name] = o.matrixWorld.clone(); }
    if (o.isMesh) o.visible = false;
  });
  return { root: gltf.scene, bones, rest };
}

export const fitMatrix = (fit) => new THREE.Matrix4().compose(new THREE.Vector3(...fit.at), new THREE.Quaternion().setFromEuler(new THREE.Euler(...(fit.rot ?? [0, 0, 0]).map((d) => d * Math.PI / 180), 'YXZ')), new THREE.Vector3(1, 1, 1));

function boneFor(target, source) {
  if (target.bones[source.name]) return target.bones[source.name];
  const bone = new THREE.Bone();
  bone.name = source.name;
  bone.position.copy(source.position);
  bone.quaternion.copy(source.quaternion);
  bone.scale.copy(source.scale);
  (source.parent?.isBone ? boneFor(target, source.parent) : target.root).add(bone);
  target.bones[source.name] = bone;
  return bone;
}

export function wear(target, gltf, fit) {
  const { skinned, attached, loose } = pieces(gltf);
  const added = [];
  for (const s of skinned) {
    s.mesh.removeFromParent();
    target.root.add(s.mesh);
    s.mesh.bind(new THREE.Skeleton(s.bones.map((b) => boneFor(target, b)), s.inverses), s.mesh.bindMatrix);
    added.push(s.mesh);
  }
  for (const a of attached) {
    a.mesh.removeFromParent();
    (target.bones[a.bone] ?? target.root).add(a.mesh);
    added.push(a.mesh);
  }
  if (fit) {
    const local = target.rest[fit.bone].clone().invert().multiply(fitMatrix(fit));
    for (const l of loose) {
      l.mesh.removeFromParent();
      l.mesh.matrix.multiplyMatrices(local, l.matrix);
      l.mesh.matrix.decompose(l.mesh.position, l.mesh.quaternion, l.mesh.scale);
      target.bones[fit.bone].add(l.mesh);
      added.push(l.mesh);
    }
  }
  return added;
}

export function lights(scene) {
  scene.add(new THREE.HemisphereLight(0xffffff, 0x8a8478, 2.2));
  const sun = new THREE.DirectionalLight(0xffffff, 1.5);
  sun.position.set(2, 4, 3);
  scene.add(sun);
}

export const paper = () => new THREE.Color(getComputedStyle(document.body).getPropertyValue('--papier-diep').trim() || '#f6f1ea');
