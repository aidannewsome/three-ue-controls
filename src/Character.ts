import { Matrix4, MathUtils, Triangle, Vector3, type InstancedMesh, type Mesh, type Object3D } from 'three'
import { Capsule } from 'three/addons/math/Capsule.js'
import { Octree } from 'three/addons/math/Octree.js'
import type { InputMappingContext } from './input.js'
import { Pawn } from './Pawn.js'

/** What a sweep touched, as Unreal's FHitResult. */
export interface HitResult {
  /** How far along the move it touched, 0 to 1. */
  time: number
  /** Away from what it touched, toward the capsule: the way it's pushed back. */
  normal: Vector3
  /** The face it touched: up for a floor, even where the capsule rests on its edge. */
  impactNormal: Vector3
}

/**
 * Unreal's sweep: slid along `move`, what does the capsule touch first? `null` if nothing. The one question a
 * Character asks of the world; it does the walking itself. Write one to use a physics engine or three-mesh-bvh.
 */
export type Sweep = (capsule: Capsule, move: Vector3) => HitResult | null

const EPS = 0.000001
const SKIN = 0.002 // m kept off what it touches, so the next sweep doesn't start inside it
// m it floats over its floor while walking, as Unreal's does (its MIN_ and MAX_FLOOR_DIST), so walking doesn't scrape
// the floor's own seams and facets, which made it stutter and stick
const FLOOR_GAP = 0.02
const UP = new Vector3(0, 1, 0)

// Without a world: a floor at y = 0, nothing else.
const sweepFloor: Sweep = (capsule, move) => {
  if (move.y >= 0) return null
  const above = capsule.start.y - capsule.radius
  if (above + move.y > 0) return null
  return { time: MathUtils.clamp(above / -move.y, 0, 1), normal: UP, impactNormal: UP }
}

// Every triangle of the meshes, instances too, in world space, in three's own Octree.
const octreeOf = (world: Object3D[]) => {
  const octree = new Octree()
  const matrix = new Matrix4()
  for (const root of world) {
    root.updateWorldMatrix(true, true)
    root.traverse((object) => {
      const mesh = object as Mesh | InstancedMesh
      if (!mesh.isMesh) return
      const geometry = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry
      const position = geometry.getAttribute('position')
      const instances = 'isInstancedMesh' in mesh ? mesh.count : 1
      for (let instance = 0; instance < instances; instance++) {
        matrix.copy(mesh.matrixWorld)
        if ('isInstancedMesh' in mesh) {
          mesh.getMatrixAt(instance, at)
          matrix.multiply(at)
        }
        for (let i = 0; i < position.count; i += 3) {
          const triangle = new Triangle(
            new Vector3().fromBufferAttribute(position, i),
            new Vector3().fromBufferAttribute(position, i + 1),
            new Vector3().fromBufferAttribute(position, i + 2),
          )
          triangle.a.applyMatrix4(matrix)
          triangle.b.applyMatrix4(matrix)
          triangle.c.applyMatrix4(matrix)
          octree.addTriangle(triangle)
        }
      }
      if (geometry !== mesh.geometry) geometry.dispose()
    })
  }
  return octree.build()
}

// three's Octree only says what a capsule overlaps, so the capsule steps along the move a quarter of its radius at a
// time, to where it first touches.
const sweepOctree =
  (octree: Octree): Sweep =>
  (capsule, move) => {
    const length = move.length()
    if (length === 0) return null
    const steps = Math.max(1, Math.ceil(length / (capsule.radius / 4)))

    for (let i = 1; i <= steps; i++) {
      probe.copy(capsule).translate(offset.copy(move).multiplyScalar(i / steps))
      probe.getCenter(centre)
      triangles.length = 0
      octree.getCapsuleTriangles(probe, triangles)

      let found: { normal: Vector3; impactNormal: Vector3; depth: number; against: number } | null = null
      for (const triangle of triangles) {
        const touch = octree.triangleCapsuleIntersect(probe, triangle)
        if (touch === false) continue
        if (touch.normal.dot(centre.clone().sub(touch.point)) < 0) touch.normal.negate() // toward the capsule
        if (-move.dot(touch.normal) <= 0) continue // moving away from it
        // Unreal's impact normal: the face itself, the one most against the move where it touches an edge
        const impactNormal = triangle.getNormal(new Vector3())
        if (impactNormal.dot(touch.normal) < 0) impactNormal.negate()
        const against = -impactNormal.dot(move)
        if (found === null || touch.depth > found.depth + 0.0001 || against > found.against) {
          found = { normal: touch.normal, impactNormal, depth: touch.depth, against }
        }
      }
      if (found === null) continue

      return {
        time: Math.max((i - 1) / steps, i / steps - found.depth / -move.dot(found.normal)), // back to its first touch
        normal: found.normal,
        impactNormal: found.impactNormal,
      }
    }
    return null
  }

const at = new Matrix4()
const probe = new Capsule()
const offset = new Vector3()
const centre = new Vector3()
const triangles: Triangle[] = []
const horizontal = new Vector3()
const wanted = new Vector3()
const remaining = new Vector3()
const step = new Vector3()
const flat = new Vector3()
const saved = new Vector3()
const beforeStep = new Vector3()
const capsule = new Capsule()

/**
 * A body that walks, after Unreal's Character: a capsule with gravity that slides along walls, steps up kerbs and
 * stairs, and walks up slopes it can stand on. Unreal's names and defaults, in metres and seconds.
 */
export class Character extends Pawn {
  /** The body's capsule, a person's size. */
  capsuleRadius = 0.34
  capsuleHeight = 1.76
  /** Eyes above the feet, where the camera sits. */
  eyeHeight = 1.52
  /** Top speed on foot, m/s. */
  maxWalkSpeed = 6
  /** How fast it speeds up, m/s². */
  maxAcceleration = 20.48
  /** How fast it slows once no key is held, m/s². */
  brakingDecelerationWalking = 20.48
  /** Grip on the ground: higher turns and stops more sharply. */
  groundFriction = 8
  /** The highest it steps up without a jump, as a kerb or a stair, m. */
  maxStepHeight = 0.45
  /** The steepest floor it can stand on, degrees. */
  walkableFloorAngle = 44.765
  /** Upward speed a jump starts with, m/s. */
  jumpZVelocity = 4.2
  /** m/s². */
  gravity = 9.8
  /** How much it can steer in the air, 0 to 1. */
  airControl = 0.05
  /** Asked what the capsule would touch: three's Octree of `world`, a floor at y = 0 without one, or your own. */
  sweep: Sweep
  /** Walking on a floor, or falling through the air, as Unreal's movement modes. */
  movementMode: 'walking' | 'falling' = 'falling'
  #floor = new Vector3(0, 1, 0) // the way the floor it stands on faces

  mappings: InputMappingContext = [
    { key: 'KeyW', action: 'MoveForward', scale: 1 },
    { key: 'ArrowUp', action: 'MoveForward', scale: 1 },
    { key: 'KeyS', action: 'MoveForward', scale: -1 },
    { key: 'ArrowDown', action: 'MoveForward', scale: -1 },
    { key: 'KeyD', action: 'MoveRight', scale: 1 },
    { key: 'ArrowRight', action: 'MoveRight', scale: 1 },
    { key: 'KeyA', action: 'MoveRight', scale: -1 },
    { key: 'ArrowLeft', action: 'MoveRight', scale: -1 },
    { key: 'Space', action: 'Jump', scale: 1 },
  ]

  /** `world`: what's solid, its meshes (instanced ones too) read once into three's Octree. Or your own `sweep`. */
  constructor({ world, sweep }: { world?: Object3D | Object3D[]; sweep?: Sweep } = {}) {
    super()
    this.sweep = sweep ?? (world ? sweepOctree(octreeOf([world].flat())) : sweepFloor)
  }

  /** The capsule where it stands. */
  getCapsule(target = new Capsule()) {
    const feet = this.position.y - this.eyeHeight + FLOOR_GAP // floating over the floor, its eyes at eyeHeight above it
    target.start.set(this.position.x, feet + this.capsuleRadius, this.position.z)
    target.end.set(this.position.x, feet + this.capsuleHeight - this.capsuleRadius, this.position.z)
    target.radius = this.capsuleRadius
    return target
  }

  override jump() {
    if (this.movementMode !== 'walking') return
    this.velocity.y = this.jumpZVelocity
    this.movementMode = 'falling'
  }

  tick(delta: number) {
    wanted.set(this.input.x, 0, this.input.z).clampLength(0, 1)
    this.input.set(0, 0, 0)
    horizontal.set(this.velocity.x, 0, this.velocity.z)

    if (this.movementMode === 'walking') {
      const speed = horizontal.length()
      if (wanted.lengthSq() > 0) {
        // friction turns the velocity toward where it's steered
        horizontal.lerp(step.copy(wanted).setLength(speed), Math.min(delta * this.groundFriction, 1))
        horizontal.addScaledVector(wanted, this.maxAcceleration * delta)
      } else {
        const slower = speed - (2 * this.groundFriction * speed + this.brakingDecelerationWalking) * delta
        horizontal.setLength(Math.max(slower, 0))
      }
    } else {
      horizontal.addScaledVector(wanted, this.maxAcceleration * this.airControl * delta)
    }
    horizontal.clampLength(0, this.maxWalkSpeed)
    this.velocity.x = horizontal.x
    this.velocity.z = horizontal.z

    if (this.movementMode === 'walking') this.#walk(delta)
    else this.#fall(delta)
  }

  #walkable(normal: Vector3) {
    return normal.y >= Math.cos(this.walkableFloorAngle * MathUtils.DEG2RAD)
  }

  // Moves as far along `move` as it can, stopping just short of what it touches.
  #moveUntilHit(move: Vector3) {
    if (move.lengthSq() < EPS) return null
    const hit = this.sweep(this.getCapsule(capsule), move)
    if (hit === null) {
      this.position.add(move)
      return null
    }
    this.position.addScaledVector(move, hit.time).addScaledVector(hit.normal, SKIN)
    return hit
  }

  #walk(delta: number) {
    this.velocity.y = 0
    // along the floor's slope, as Unreal's ComputeGroundMovementDelta, so up a ramp isn't into it
    remaining.copy(this.velocity).multiplyScalar(delta)
    remaining.y = -(this.#floor.x * remaining.x + this.#floor.z * remaining.z) / this.#floor.y

    for (let i = 0; i < 3 && remaining.lengthSq() > EPS; i++) {
      const hit = this.#moveUntilHit(remaining)
      if (hit === null) break
      remaining.multiplyScalar(1 - hit.time)

      if (this.#walkable(hit.impactNormal)) {
        // a slope it can stand on: on up it
        remaining.addScaledVector(hit.normal, -remaining.dot(hit.normal))
      } else if (this.#stepUp(remaining)) {
        break
      } else {
        // a wall: slide along it, level
        flat.set(hit.normal.x, 0, hit.normal.z).normalize()
        remaining.addScaledVector(flat, -remaining.dot(flat))
        this.velocity.addScaledVector(flat, -this.velocity.dot(flat))
      }
    }

    // down steps and slopes, or off an edge
    if (!this.#findFloor(this.maxStepHeight)) this.movementMode = 'falling'
  }

  // Up and over something no higher than a step, onto a floor; or back where it was.
  #stepUp(move: Vector3) {
    beforeStep.copy(this.position)
    this.#moveUntilHit(step.set(0, this.maxStepHeight, 0))
    const climbed = this.position.y - beforeStep.y
    if (this.#moveUntilHit(move) === null && this.#findFloor(climbed)) return true
    this.position.copy(beforeStep)
    return false
  }

  // Down to a floor it can stand on within `distance`, if there's one.
  #findFloor(distance: number) {
    saved.copy(this.position)
    const hit = this.#moveUntilHit(step.set(0, -distance - FLOOR_GAP, 0))
    if (hit !== null && this.#walkable(hit.impactNormal)) {
      this.position.y += FLOOR_GAP - SKIN
      this.#floor.copy(hit.impactNormal)
      return true
    }
    this.position.copy(saved)
    return false
  }

  #fall(delta: number) {
    this.velocity.y -= this.gravity * delta
    remaining.copy(this.velocity).multiplyScalar(delta)

    for (let i = 0; i < 3 && remaining.lengthSq() > EPS; i++) {
      const hit = this.#moveUntilHit(remaining)
      if (hit === null) break

      if (this.#walkable(hit.impactNormal) && this.velocity.y <= 0) {
        this.#floor.copy(hit.impactNormal)
        this.position.y += FLOOR_GAP - SKIN
        this.movementMode = 'walking'
        this.velocity.y = 0
        break
      }
      // slide along it
      remaining.multiplyScalar(1 - hit.time)
      remaining.addScaledVector(hit.normal, -remaining.dot(hit.normal))
      const into = this.velocity.dot(hit.normal)
      if (into < 0) this.velocity.addScaledVector(hit.normal, -into)
    }
  }
}
