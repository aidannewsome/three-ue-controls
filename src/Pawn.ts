import { Euler, Object3D, Vector3 } from 'three'
import type { InputMappingContext } from './input.js'

const euler = new Euler(0, 0, 0, 'YXZ')

/**
 * Something PlayerController can possess. Put the camera inside it. Its position is the eyes; it turns by yaw and pitch and
 * never rolls.
 */
export abstract class Pawn extends Object3D {
  /** m/s. */
  readonly velocity = new Vector3()
  /** The keys that move it, its own defaults. Change them to remap. */
  abstract mappings: InputMappingContext

  protected readonly input = new Vector3()

  /** Asks it to move along a world direction this frame. */
  addMovementInput(direction: Vector3, scale = 1) {
    this.input.addScaledVector(direction, scale)
  }

  /** Radians. */
  addLookInput(yaw: number, pitch: number) {
    euler.setFromQuaternion(this.quaternion, 'YXZ')
    euler.y += yaw
    euler.x += pitch
    euler.z = 0
    this.quaternion.setFromEuler(euler)
  }

  jump() {}

  /** Moves it by this frame's input. PlayerController calls it each frame. */
  abstract tick(delta: number): void

  /** Stops it dead, as on being possessed or let go. */
  stop() {
    this.velocity.set(0, 0, 0)
    this.input.set(0, 0, 0)
  }
}
