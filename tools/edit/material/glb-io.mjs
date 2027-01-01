import { writeFileSync } from 'node:fs';
import { readGlb, readAccessor, writeGlb } from '../../../catalog/tools/glb.mjs';
export function read(f){const glb=readGlb(f),j=glb.json;
const acc=i=>(j.accessors[i].componentType===5126?Float32Array:Uint32Array).from(readAccessor(glb,i).data);
const p=j.meshes[0].primitives[0];return {j,P:acc(p.attributes.POSITION),N:acc(p.attributes.NORMAL),U:acc(p.attributes.TEXCOORD_0),I:acc(p.indices)}}
export function write(f,j0,P,N,U,I){const j=JSON.parse(JSON.stringify(j0));const n=P.length/3;const Ia=n>65535?new Uint32Array(I):new Uint16Array(I);
const bufs=[Buffer.from(new Float32Array(P).buffer),Buffer.from(new Float32Array(N).buffer),Buffer.from(new Float32Array(U).buffer),Buffer.from(Ia.buffer,0,Ia.byteLength)];
let off=0;j.bufferViews=bufs.map((b,i)=>{const v={buffer:0,byteOffset:off,byteLength:b.length,target:i==3?34963:34962};off+=b.length;off=(off+3)&~3;return v});
const mn=[1e9,1e9,1e9],mx=[-1e9,-1e9,-1e9];for(let i=0;i<P.length;i++){const k=i%3;if(P[i]<mn[k])mn[k]=P[i];if(P[i]>mx[k])mx[k]=P[i]}
j.accessors=[{bufferView:0,componentType:5126,count:n,type:'VEC3',min:mn,max:mx},{bufferView:1,componentType:5126,count:n,type:'VEC3'},{bufferView:2,componentType:5126,count:n,type:'VEC2'},{bufferView:3,componentType:n>65535?5125:5123,count:I.length,type:'SCALAR'}];
const bin=Buffer.alloc(off);let o=0;for(const b of bufs){b.copy(bin,o);o+=b.length;o=(o+3)&~3}
j.buffers=[{byteLength:bin.length}];j.meshes[0].primitives[0]={attributes:{POSITION:0,NORMAL:1,TEXCOORD_0:2},indices:3,material:j.meshes[0].primitives[0].material};
writeGlb(f,j,bin,writeFileSync)}
export function weld(P,eps=1e-4){const m=new Map(),w=new Int32Array(P.length/3);let n=0;for(let i=0;i<P.length/3;i++){const k=Math.round(P[3*i]/eps)+','+Math.round(P[3*i+1]/eps)+','+Math.round(P[3*i+2]/eps);if(!m.has(k))m.set(k,n++);w[i]=m.get(k)}return {w,n}}
