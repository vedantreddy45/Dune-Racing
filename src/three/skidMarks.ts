import * as THREE from 'three';

const CAPACITY = 360;
const LIFE_SECONDS = 12;

export class SkidMarks {
  private readonly geometry: THREE.PlaneGeometry;
  private readonly material: THREE.MeshBasicMaterial;
  private readonly mesh: THREE.InstancedMesh;
  private readonly transform = new THREE.Object3D();
  private readonly rotation = new THREE.Matrix4();
  private readonly across = new THREE.Vector3();
  private readonly up = new THREE.Vector3();
  private readonly along = new THREE.Vector3();
  private readonly expiry = new Float64Array(CAPACITY);
  private readonly archived = new THREE.Matrix4().makeScale(0, 0, 0);
  private cursor = 0;

  constructor(scene: THREE.Scene) {
    this.geometry = new THREE.PlaneGeometry(1, 1);
    this.geometry.rotateX(-Math.PI / 2);
    this.material = new THREE.MeshBasicMaterial({
      color: '#182027', transparent: true, opacity: 0.48, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2,
    });
    this.mesh = new THREE.InstancedMesh(this.geometry, this.material, CAPACITY);
    this.mesh.frustumCulled = false;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.clear();
    scene.add(this.mesh);
  }

  public draw(a: THREE.Vector3, b: THREE.Vector3, time: number, width: number): void {
    this.along.subVectors(b, a);
    const length = this.along.length();
    if (length <= 0.15 || length > 4) return;
    this.along.multiplyScalar(1 / length);
    this.across.set(this.along.z, 0, -this.along.x).normalize();
    this.up.crossVectors(this.along, this.across);
    this.rotation.makeBasis(this.across, this.up, this.along);
    this.transform.quaternion.setFromRotationMatrix(this.rotation);
    this.transform.position.addVectors(a, b).multiplyScalar(0.5);
    this.transform.scale.set(width, 1, length + 0.055);
    this.transform.updateMatrix();
    this.mesh.setMatrixAt(this.cursor, this.transform.matrix);
    this.expiry[this.cursor] = time + LIFE_SECONDS;
    this.cursor = (this.cursor + 1) % CAPACITY;
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  public update(time: number): void {
    for (let i = 0; i < CAPACITY; i++) {
      if (this.expiry[i] === 0 || this.expiry[i] > time) continue;
      this.expiry[i] = 0;
      this.mesh.setMatrixAt(i, this.archived);
      this.mesh.instanceMatrix.needsUpdate = true;
    }
  }

  public clear(): void {
    this.cursor = 0;
    this.expiry.fill(0);
    for (let i = 0; i < CAPACITY; i++) this.mesh.setMatrixAt(i, this.archived);
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  public dispose(): void {
    this.mesh.parent?.remove(this.mesh);
    this.mesh.dispose();
    this.geometry.dispose();
    this.material.dispose();
  }
}
