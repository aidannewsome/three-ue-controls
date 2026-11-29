import { Controls, Euler, MathUtils, Quaternion, Vector3, type PerspectiveCamera } from 'three'
import { Character } from './Character.js'
import type { InputAction } from './input.js'
import type { Pawn } from './Pawn.js'
import { SpectatorPawn } from './SpectatorPawn.js'

export interface PlayerControllerEventMap {
  change: {}
}

const CHANGE = { type: 'change' } as const
const EPS = 0.000001
const PI_2 = Math.PI / 2
const SCROLL_PAUSE = 200 // ms between separate scrolls
const LINE = 33 // px per scrolled line: Firefox's notch of 3 lines ≈ 100 px, as elsewhere
const PAGE = 800
const DRAG = 3 // px a press moves before it's a drag, not a click
const MOVES: InputAction[] = ['MoveForward', 'MoveRight', 'MoveUp', 'MoveLocalUp']

const euler = new Euler(0, 0, 0, 'YXZ')
const forwardOf = new Vector3()
const rightOf = new Vector3()
const upOf = new Vector3()
const push = new Vector3()
const lastPosition = new Vector3()
const lastQuaternion = new Quaternion()

/**
 * The player: keys, mouse and trackpad turned into actions for the pawn it possesses, as Unreal's Player Controller.
 * The README lists the inputs and settings.
 */
export class PlayerController extends Controls<PlayerControllerEventMap> {
  declare object: Pawn // narrowed here: older @types/three takes no second type argument

  /** Share of a spectator's `speed` one wheel notch changes. */
  speedStep = 0.1
  /** Trackpad scroll, in pixels, per speed step. */
  speedScroll = 100
  /** Radians per pixel. */
  lookSpeed = 0.2 * MathUtils.DEG2RAD
  /** Metres per pixel when panning, at speed 1. */
  dragSpeed = 0.01
  /** Metres per wheel notch. */
  wheelStep = 0.96
  pinchSpeed = 4
  /** Degrees per second² while Zoom is held. */
  fovAcceleration = 1200
  fovDamping = 10
  /** Degrees across the view, as Unreal measures it (three's `fov` is up and down). */
  minFov = 5
  maxFov = 170
  /** Radians from straight up. */
  minPolarAngle = 0
  maxPolarAngle = Math.PI
  enableKeys = true
  /** A spectator's letter keys move it only while a mouse button is held, Unreal's default. */
  holdToFly = false

  #pressed = new Set<string>()
  #buttons = 0
  #modified = false
  #pinch = 0
  #scrolled = 0
  #scrolledAt = -Infinity
  #fovVelocity = 0
  #fovBefore = -1
  #moved = false
  #locking = false
  #dragged = 0
  #wasLocked = false

  constructor(pawn: Pawn, domElement: HTMLElement | null = null) {
    super(pawn, domElement)
    if (domElement !== null) this.connect(domElement)
  }

  /** Takes control of a pawn, letting go of the last, as Unreal's Possess. */
  possess(pawn: Pawn) {
    this.object.stop()
    pawn.stop()
    this.object = pawn
    this.#fovBefore = -1
    this.#fovVelocity = 0
    this.#unlock()
    this.dispatchEvent(CHANGE)
  }

  override connect(element: HTMLElement) {
    super.connect(element)
    // keys reach it when it has focus, as a game embedded in a page: typing elsewhere doesn't move the pawn
    if (!element.hasAttribute('tabindex')) element.tabIndex = 0
    element.addEventListener('keydown', this.#onKeyDown)
    element.addEventListener('keyup', this.#onKeyUp)
    element.addEventListener('blur', this.#onBlur)
    element.addEventListener('pointerdown', this.#onPointerDown)
    element.addEventListener('pointermove', this.#onPointerMove)
    element.addEventListener('pointerup', this.#onPointerUp)
    element.addEventListener('pointercancel', this.#onPointerUp)
    element.addEventListener('wheel', this.#onWheel, { passive: false })
    element.addEventListener('contextmenu', this.#onContextMenu)
    element.style.touchAction = 'none' // the browser mustn't scroll or zoom the page on a touch
  }

  override disconnect() {
    const element = this.domElement as HTMLElement | null
    if (element === null) return
    element.removeEventListener('keydown', this.#onKeyDown)
    element.removeEventListener('keyup', this.#onKeyUp)
    element.removeEventListener('blur', this.#onBlur)
    element.removeEventListener('pointerdown', this.#onPointerDown)
    element.removeEventListener('pointermove', this.#onPointerMove)
    element.removeEventListener('pointerup', this.#onPointerUp)
    element.removeEventListener('pointercancel', this.#onPointerUp)
    element.removeEventListener('wheel', this.#onWheel)
    element.removeEventListener('contextmenu', this.#onContextMenu)
    element.style.touchAction = 'auto'
  }

  override dispose() {
    this.disconnect()
  }

  /** Call every frame with the seconds since the last. */
  override update(delta: number) {
    if (!this.enabled) return
    delta = Math.min(delta, 1) // never teleport after a long pause

    const pawn = this.object
    const camera = this.#camera()
    const flying = pawn instanceof SpectatorPawn
    const held = this.#buttons !== 0

    const forward = this.#action('MoveForward') + this.#pinch
    const right = this.#action('MoveRight')
    const up = flying ? this.#action('MoveUp') : 0
    const localUp = flying ? this.#action('MoveLocalUp') : 0
    const zoom = this.#action('Zoom')
    this.#pinch = 0

    if (flying) {
      forwardOf.set(0, 0, -1).applyQuaternion(pawn.quaternion)
      rightOf.set(1, 0, 0).applyQuaternion(pawn.quaternion)
    } else {
      // walking goes where it faces, level, however far up or down it looks
      const yaw = euler.setFromQuaternion(pawn.quaternion, 'YXZ').y
      forwardOf.set(-Math.sin(yaw), 0, -Math.cos(yaw))
      rightOf.set(Math.cos(yaw), 0, -Math.sin(yaw))
    }
    upOf.set(0, 1, 0).applyQuaternion(pawn.quaternion)
    push.set(0, 0, 0).addScaledVector(forwardOf, forward).addScaledVector(rightOf, right).addScaledVector(upOf, localUp)
    push.y += up
    pawn.addMovementInput(push)

    lastPosition.copy(pawn.position)
    lastQuaternion.copy(pawn.quaternion)
    pawn.tick(delta)

    const fov = camera?.fov
    if (camera)
      this.#zoom(camera, zoom, forward !== 0 || right !== 0 || up !== 0 || localUp !== 0 || zoom !== 0, held, delta)

    if (
      this.#moved ||
      lastPosition.distanceToSquared(pawn.position) > EPS ||
      !lastQuaternion.equals(pawn.quaternion) ||
      camera?.fov !== fov
    ) {
      this.#moved = false
      this.dispatchEvent(CHANGE)
    }
  }

  #camera() {
    return this.object.getObjectByProperty('isPerspectiveCamera', true) as PerspectiveCamera | undefined
  }

  // The sum of the held keys mapped to an action.
  #action(action: InputAction) {
    if (!this.enableKeys || this.#modified) return 0
    const needsButton = this.holdToFly && this.#buttons === 0 && this.object instanceof SpectatorPawn
    let sum = 0
    for (const mapping of this.object.mappings) {
      if (mapping.action !== action || !this.#pressed.has(mapping.key)) continue
      if (needsButton && mapping.key.startsWith('Key')) continue // letter keys, as in Unreal
      sum += mapping.scale
    }
    return sum
  }

  // The field of view eases as movement does, and springs back once let go.
  #zoom(camera: PerspectiveCamera, zoom: number, pushed: boolean, held: boolean, delta: number) {
    const across = horizontalFov(camera.fov, camera.aspect)
    let next = across

    if (zoom !== 0 && this.#fovBefore < 0) this.#fovBefore = across

    this.#fovVelocity += zoom * this.fovAcceleration * delta
    this.#fovVelocity *= 1 - Math.min(this.fovDamping * delta, 0.75)
    if (Math.abs(this.#fovVelocity) < EPS) this.#fovVelocity = 0
    if (this.#fovVelocity !== 0) next = MathUtils.clamp(next + this.#fovVelocity * delta, this.minFov, this.maxFov)

    if (this.#fovBefore >= 0 && !pushed && !held) {
      this.#fovVelocity = 0
      const distance = Math.abs(next - this.#fovBefore)
      if (distance > 0.1) {
        next += Math.sign(this.#fovBefore - next) * distance * delta * 10
      } else {
        next = this.#fovBefore
        this.#fovBefore = -1
      }
    }

    if (next !== across) {
      camera.fov = verticalFov(next, camera.aspect)
      camera.updateProjectionMatrix()
    }
  }

  #changeSpeed(deltaY: number) {
    const pawn = this.object
    if (!(pawn instanceof SpectatorPawn)) return
    const step = deltaY < 0 ? this.speedStep : -this.speedStep
    pawn.speed = MathUtils.clamp(pawn.speed * (1 + step), pawn.minSpeed, pawn.maxSpeed)
  }

  // A wheel notch steps at once; a trackpad's stream of small scrolls steps every `speedScroll` pixels.
  #scrollSpeed(deltaY: number, time: number) {
    if (time - this.#scrolledAt > SCROLL_PAUSE) {
      this.#scrolled = 0
      this.#changeSpeed(deltaY)
    } else {
      this.#scrolled += deltaY
      while (Math.abs(this.#scrolled) >= this.speedScroll) {
        this.#changeSpeed(this.#scrolled)
        this.#scrolled -= Math.sign(this.#scrolled) * this.speedScroll
      }
    }
    this.#scrolledAt = time
  }

  #isSteering() {
    return MOVES.some((action) => this.#action(action) !== 0)
  }

  #look(x: number, y: number) {
    euler.setFromQuaternion(this.object.quaternion, 'YXZ')
    const pitch = MathUtils.clamp(euler.x + y * this.lookSpeed, PI_2 - this.maxPolarAngle, PI_2 - this.minPolarAngle)
    this.object.addLookInput(-x * this.lookSpeed, pitch - euler.x)
    this.#moved = true
  }

  #move(x: number, y: number, z: number) {
    this.object.position.x += x
    this.object.position.y += y
    this.object.position.z += z
    this.#moved = true
  }

  #dispatchIfMoved() {
    if (this.#moved) this.dispatchEvent(CHANGE)
    this.#moved = false
  }

  #isLocked() {
    const element = this.domElement as HTMLElement | null
    return element !== null && element.ownerDocument.pointerLockElement === element
  }

  // Hides the cursor and frees the mouse from the window's edges. Raw input, as Unreal reads it, where the browser has it.
  #lock() {
    const element = this.domElement as HTMLElement | null
    if (element === null || this.#isLocked() || this.#locking) return
    this.#locking = true
    const done = () => (this.#locking = false)
    Promise.resolve(element.requestPointerLock?.({ unadjustedMovement: true }))
      .catch(() => element.requestPointerLock?.())
      .catch(() => {}) // refused, as just after Esc: the cursor stays
      .finally(done)
  }

  #unlock() {
    if (this.#isLocked()) (this.domElement as HTMLElement).ownerDocument.exitPointerLock()
  }

  #onKeyDown = (event: KeyboardEvent) => {
    if (!this.enabled) return
    this.#pressed.add(event.code)
    this.#modified = event.altKey || event.ctrlKey || event.metaKey || event.shiftKey
    if (this.#modified) return
    const mapped = this.object.mappings.filter((mapping) => mapping.key === event.code)
    if (mapped.length > 0) event.preventDefault() // Space and the arrows would scroll the page
    if (mapped.some((mapping) => mapping.action === 'Jump') && !event.repeat) this.object.jump()
  }

  #onKeyUp = (event: KeyboardEvent) => {
    this.#pressed.delete(event.code)
    this.#modified = event.altKey || event.ctrlKey || event.metaKey || event.shiftKey
  }

  #onBlur = () => {
    this.#pressed.clear()
    this.#buttons = 0
    this.#modified = false
  }

  #onPointerDown = (event: PointerEvent) => {
    if (!this.enabled) return
    const element = this.domElement as HTMLElement
    this.#buttons = event.buttons
    element.focus({ preventScroll: true })
    element.setPointerCapture(event.pointerId)
    this.#dragged = 0
  }

  #onPointerMove = (event: PointerEvent) => {
    this.#buttons = event.buttons // a second button comes as a move, not a down
    if (!this.enabled) return

    // browsers report a jump in the first movement after the cursor is hidden or shown: that one's left out
    const locked = this.#isLocked()
    if (locked !== this.#wasLocked) {
      this.#wasLocked = locked
      return
    }

    const x = event.movementX
    const y = -event.movementY // up the screen is positive

    if (this.#buttons === 0) return
    this.#dragged += Math.abs(x) + Math.abs(y)
    // a drag hides the cursor and frees it of the page's edges, as the editor's does; a click keeps it
    if (this.#dragged > DRAG) this.#lock()

    if (this.object instanceof Character) {
      this.#look(x, y) // any button looks: a character has nothing to pan
      this.#dispatchIfMoved()
      return
    }

    const left = (this.#buttons & 1) !== 0
    const right = (this.#buttons & 2) !== 0
    const middle = (this.#buttons & 4) !== 0
    const step = this.dragSpeed * (this.object instanceof SpectatorPawn ? this.object.speed : 1)

    if (middle && !event.altKey) {
      rightOf.set(1, 0, 0).applyQuaternion(this.object.quaternion)
      upOf.set(0, 1, 0).applyQuaternion(this.object.quaternion)
      this.#move(
        (rightOf.x * x + upOf.x * y) * step,
        (rightOf.y * x + upOf.y * y) * step,
        (rightOf.z * x + upOf.z * y) * step,
      )
    } else if (left && right) {
      // pans level with the ground
      const yaw = euler.setFromQuaternion(this.object.quaternion, 'YXZ').y
      this.#move(Math.cos(yaw) * x * step, y * step, -Math.sin(yaw) * x * step)
    } else if (left || right) {
      this.#look(x, y)
    }

    this.#dispatchIfMoved()
  }

  #onPointerUp = (event: PointerEvent) => {
    const element = this.domElement as HTMLElement
    this.#buttons = event.buttons
    if (element.hasPointerCapture(event.pointerId)) element.releasePointerCapture(event.pointerId)
    if (this.#buttons === 0) this.#unlock()
  }

  #onWheel = (event: WheelEvent) => {
    if (!this.enabled) return
    event.preventDefault()
    if (!(this.object instanceof SpectatorPawn)) return

    const flying = this.#buttons !== 0
    const steering = !flying && this.#isSteering()

    if ((flying || steering) && event.ctrlKey) {
      // two fingers are changing the speed
    } else if (flying) {
      if (event.deltaY !== 0) this.#changeSpeed(event.deltaY)
    } else if (steering) {
      // a trackpad can't hold a button, so a held movement key does the same
      const scale = event.deltaMode === 1 ? LINE : event.deltaMode === 2 ? PAGE : 1
      if (event.deltaY !== 0) this.#scrollSpeed(event.deltaY * scale, event.timeStamp)
    } else if (event.ctrlKey) {
      // a pinch arrives as a wheel with Ctrl held; browsers scale a pinch by e^(-deltaY / 100)
      this.#pinch = (-event.deltaY / 100) * this.pinchSpeed
    } else if (event.deltaY !== 0) {
      forwardOf.set(0, 0, -1).applyQuaternion(this.object.quaternion)
      const step = event.deltaY < 0 ? this.wheelStep : -this.wheelStep
      this.#move(forwardOf.x * step, forwardOf.y * step, forwardOf.z * step)
    }

    this.#dispatchIfMoved()
  }

  #onContextMenu = (event: Event) => {
    if (this.enabled) event.preventDefault()
  }
}

// Unreal measures field of view across, three up and down. In degrees.
const horizontalFov = (fov: number, aspect: number) =>
  2 * Math.atan(Math.tan((fov * MathUtils.DEG2RAD) / 2) * aspect) * MathUtils.RAD2DEG

const verticalFov = (fov: number, aspect: number) =>
  2 * Math.atan(Math.tan((fov * MathUtils.DEG2RAD) / 2) / aspect) * MathUtils.RAD2DEG
