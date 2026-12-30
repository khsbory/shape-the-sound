import * as T from 'three'

// Only meshes explicitly authored by the opaque shape factory are eligible.
// Each batch stays in its original parent's local coordinate system.
const parts=new WeakMap()

export function batchRigidParts(parent,eligible){
 const buckets=new Map()
 for(const m of parent.children){
  if(!eligible.has(m)||!m.isMesh||m.isInstancedMesh||m.children.length||!m.visible)continue
  const a=m.material
  if(!a?.isMeshStandardMaterial||a.transparent||a.opacity!==1||a.map||a.vertexColors||a.side!==T.FrontSide||!a.depthWrite||!a.depthTest||!a.colorWrite)continue
  if(!m.castShadow||!m.receiveShadow||m.renderOrder!==0||m.layers.mask!==1||m.scale.x<=0||m.scale.y<=0||m.scale.z<=0)continue
  if(!buckets.has(m.geometry))buckets.set(m.geometry,[])
  buckets.get(m.geometry).push(m)
 }
 const batches=[]
 for(const [geometry,items] of buckets){
  if(items.length<2)continue
  const material=items[0].material.clone()
  material.color.setRGB(1,1,1)
  const mesh=new T.InstancedMesh(geometry,material,items.length)
  mesh.castShadow=mesh.receiveShadow=true
  const matrices=[]
  items.forEach((m,i)=>{
   m.updateMatrix()
   mesh.setMatrixAt(i,m.matrix)
   mesh.setColorAt(i,m.material.color)
   matrices.push(m.matrix.clone())
  })
  mesh.computeBoundingBox()
  mesh.computeBoundingSphere()
  mesh.matrixAutoUpdate=false
  mesh.updateMatrix()
  parts.set(mesh,matrices)
  for(const m of items){
   parent.remove(m)
   // The factory creates a private material for every source mesh.
   // Geometry remains shared by the batch and other scene objects.
   m.material.dispose()
  }
  parent.add(mesh)
  batches.push(mesh)
 }
 return batches
}

// Map labels previously tested each part's transformed geometry AABB.
// A union AABB would incorrectly close gaps between separate parts.
export function eachWorldBox(object,box,visit){
 const geometry=object.geometry
 if(!geometry)return
 const local=parts.get(object)
 if(local){
  if(!geometry.boundingBox)geometry.computeBoundingBox()
  const matrix=new T.Matrix4()
  for(const transform of local){
   matrix.multiplyMatrices(object.matrixWorld,transform)
   visit(box.copy(geometry.boundingBox).applyMatrix4(matrix))
  }
 }else if(object.isInstancedMesh){
  if(!object.boundingBox)object.computeBoundingBox()
  visit(box.copy(object.boundingBox).applyMatrix4(object.matrixWorld))
 }else{
  if(!geometry.boundingBox)geometry.computeBoundingBox()
  visit(box.copy(geometry.boundingBox).applyMatrix4(object.matrixWorld))
 }
}
