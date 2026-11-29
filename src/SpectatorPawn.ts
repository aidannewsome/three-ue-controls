import type { InputMappingContext } from './input.js'
import { Pawn } from './Pawn.js'

const EPS = 0.000001

/** Flies, with no body, eased as the Unreal Editor's camera: it speeds up, then glides to a stop. */
export class SpectatorPawn extends Pawn {
  /** Multiplies every movement. Scrolling with a button or a movement key held changes it. */
  speed = 1
  minSpeed = 0.00001
  maxSpeed = 10000
  /** m/s² at speed 1. */
  acceleration = 200
  /** Per second. With `acceleration`, sets the top speed (about 17 m/s). */
  damping = 10

  mappings: InputMappingContext = [
    { key: 'KeyW', action: 'MoveForward', scale: 1 },
    { key: 'ArrowUp', action: 'MoveForward', scale: 1 },
    { key: 'Numpad8', action: 'MoveForward', scale: 1 },
    { key: 'KeyS', action: 'MoveForward', scale: -1 },
    { key: 'ArrowDown', action: 'MoveForward', scale: -1 },
    { key: 'Numpad2', action: 'MoveForward', scale: -1 },
    { key: 'KeyD', action: 'MoveRight', scale: 1 },
    { key: 'ArrowRight', action: 'MoveRight', scale: 1 },
    { key: 'Numpad6', action: 'MoveRight', scale: 1 },
    { key: 'KeyA', action: 'MoveRight', scale: -1 },
    { key: 'ArrowLeft', action: 'MoveRight', scale: -1 },
    { key: 'Numpad4', action: 'MoveRight', scale: -1 },
    { key: 'KeyE', action: 'MoveUp', scale: 1 },
    { key: 'PageUp', action: 'MoveUp', scale: 1 },
    { key: 'Numpad9', action: 'MoveUp', scale: 1 },
    { key: 'KeyQ', action: 'MoveUp', scale: -1 },
    { key: 'PageDown', action: 'MoveUp', scale: -1 },
    { key: 'Numpad7', action: 'MoveUp', scale: -1 },
    { key: 'KeyR', action: 'MoveLocalUp', scale: 1 },
    { key: 'KeyF', action: 'MoveLocalUp', scale: -1 },
    { key: 'KeyZ', action: 'Zoom', scale: 1 },
    { key: 'Numpad1', action: 'Zoom', scale: 1 },
    { key: 'KeyC', action: 'Zoom', scale: -1 },
    { key: 'Numpad3', action: 'Zoom', scale: -1 },
  ]

  tick(delta: number) {
    this.velocity.addScaledVector(this.input, this.acceleration * this.speed * delta)
    this.input.set(0, 0, 0)
    this.velocity.multiplyScalar(1 - Math.min(this.damping * delta, 0.75))
    if (this.velocity.lengthSq() < EPS) this.velocity.set(0, 0, 0)
    this.position.addScaledVector(this.velocity, delta)
  }
}
