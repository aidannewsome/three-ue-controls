import { Controls, Euler, MathUtils, Vector3, type PerspectiveCamera } from 'three'

export interface UEControlsEventMap {
  change: {}
}

export interface UEControlsKeys {
  FORWARD: string[]
  BACKWARD: string[]
  LEFT: string[]
  RIGHT: string[]
  UP: string[]
  DOWN: string[]
  LOCAL_UP: string[]
  LOCAL_DOWN: string[]
  WIDEN: string[]
  NARROW: string[]
}

const CHANGE = { type: 'change' } as const
const EPS = 0.000001
const PI_2 = Math.PI / 2
const SCROLL_PAUSE = 200 // ms between separate scrolls
const LINE = 33 // px per scrolled line: Firefox's notch of 3 lines ≈ 100 px, as elsewhere
const PAGE = 800
const MOVING: (keyof UEControlsKeys)[] = [
  'FORWARD',
  'BACKWARD',
  'LEFT',
  'RIGHT',
  'UP',
  'DOWN',
  'LOCAL_UP',
  'LOCAL_DOWN',
]
const ARROWS = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'PageUp', 'PageDown']

const euler = new Euler(0, 0, 0, 'YXZ')
const forwardOf = new Vector3()
const rightOf = new Vector3()
const upOf = new Vector3()
const push = new Vector3()
const lastPosition = new Vector3()

/** Camera controls that move like the Unreal Editor's viewport. The README lists the inputs and settings. */
export class UEControls extends Controls<UEControlsEventMap> {
  declare object: PerspectiveCamera // narrowed here: older @types/three takes no second type argument

  /** Multiplies every movement. */
  speed = 1
  minSpeed = 0.00001
  maxSpeed = 10000
  /** Share of `speed` one wheel notch changes. */
  speedStep = 0.1
  /** Trackpad scroll, in pixels, per speed step. */
  speedScroll = 100
  /** m/s² at speed 1. */
  acceleration = 200
  /** Per second. With `acceleration`, sets the top speed (about 17 m/s). */
  damping = 10
  /** Radians per pixel. */
  lookSpeed = 0.2 * MathUtils.DEG2RAD
  /** Metres per pixel when panning, at speed 1. */
  dragSpeed = 0.01
  /** Metres per wheel notch. */
  wheelStep = 0.96
  pinchSpeed = 4
  /** Degrees per second² while Z or C is held. */
  fovAcceleration = 1200
  fovDamping = 10
  /** Degrees across the view, as Unreal measures it (three's `fov` is up and down). */
  minFov = 5
  maxFov = 170
  /** Radians from straight up. */
  minPolarAngle = 0
  maxPolarAngle = Math.PI
  enableKeys = true
  /** Letter keys move only while a mouse button is held, Unreal's default. */
  holdToFly = false
  /** By `KeyboardEvent.code`. */
  keys: UEControlsKeys = {
    FORWARD: ['KeyW'],
    BACKWARD: ['KeyS'],
    LEFT: ['KeyA'],
    RIGHT: ['KeyD'],
    UP: ['KeyE'],
    DOWN: ['KeyQ'],
    LOCAL_UP: ['KeyR'],
    LOCAL_DOWN: ['KeyF'],
    WIDEN: ['KeyZ'],
    NARROW: ['KeyC'],
  }
  /** m/s. */
  readonly velocity = new Vector3()

  #pressed = new Set<string>()
  #buttons = 0
  #modified = false
  #pinch = 0
  #scrolled = 0
  #scrolledAt = -Infinity
  #fovVelocity = 0
  #fovBefore = -1
  #moved = false

  constructor(camera: PerspectiveCamera, domElement: HTMLElement | null = null) {
    super(camera, domElement)
    if (domElement !== null) this.connect(domElement)
  }

  override connect(element: HTMLElement) {
    super.connect(element)

    window.addEventListener('keydown', this.#onKeyDown)
    window.addEventListener('keyup', this.#onKeyUp)
    window.addEventListener('blur', this.#onBlur)

    element.addEventListener('pointerdown', this.#onPointerDown)
    element.addEventListener('pointermove', this.#onPointerMove)
    element.addEventListener('pointerup', this.#onPointerUp)
    element.addEventListener('pointercancel', this.#onPointerUp)
    element.addEventListener('wheel', this.#onWheel, { passive: false })
    element.addEventListener('contextmenu', this.#onContextMenu)
    element.style.touchAction = 'none' // the browser mustn't scroll or zoom the page on a touch
  }

  override disconnect() {
    window.removeEventListener('keydown', this.#onKeyDown)
    window.removeEventListener('keyup', this.#onKeyUp)
    window.removeEventListener('blur', this.#onBlur)

    const element = this.domElement as HTMLElement | null
    if (element === null) return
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

    delta = Math.min(delta, 1) // never teleport the camera after a long pause

    const camera = this.object
    const flying = this.#buttons !== 0
    const arrows = this.enableKeys && !this.#modified
    const keys = arrows && (!this.holdToFly || flying)

    // E and Q move along world up, R and F along the camera's
    const forward =
      this.#key(keys, 'FORWARD', arrows, 'ArrowUp', 'Numpad8') -
      this.#key(keys, 'BACKWARD', arrows, 'ArrowDown', 'Numpad2') +
      this.#pinch
    const right =
      this.#key(keys, 'RIGHT', arrows, 'ArrowRight', 'Numpad6') -
      this.#key(keys, 'LEFT', arrows, 'ArrowLeft', 'Numpad4')
    const up =
      this.#key(keys, 'UP', arrows, 'PageUp', 'Numpad9') - this.#key(keys, 'DOWN', arrows, 'PageDown', 'Numpad7')
    const localUp = this.#key(keys, 'LOCAL_UP') - this.#key(keys, 'LOCAL_DOWN')
    const widen = this.#key(keys, 'WIDEN', arrows, null, 'Numpad1') - this.#key(keys, 'NARROW', arrows, null, 'Numpad3')
    this.#pinch = 0

    camera.getWorldDirection(forwardOf)
    rightOf.set(1, 0, 0).applyQuaternion(camera.quaternion)
    upOf.set(0, 1, 0).applyQuaternion(camera.quaternion)

    push.set(0, 0, 0).addScaledVector(forwardOf, forward).addScaledVector(rightOf, right).addScaledVector(upOf, localUp)
    push.y += up

    this.velocity.addScaledVector(push, this.acceleration * this.speed * delta)
    this.velocity.multiplyScalar(1 - Math.min(this.damping * delta, 0.75))
    if (this.velocity.lengthSq() < EPS) this.velocity.set(0, 0, 0)

    lastPosition.copy(camera.position)
    camera.position.addScaledVector(this.velocity, delta)

    // the field of view eases the same way, and springs back once let go
    const fov = camera.fov
    const across = horizontalFov(fov, camera.aspect)
    let next = across

    if (widen !== 0 && this.#fovBefore < 0) this.#fovBefore = across

    this.#fovVelocity += widen * this.fovAcceleration * delta
    this.#fovVelocity *= 1 - Math.min(this.fovDamping * delta, 0.75)
    if (Math.abs(this.#fovVelocity) < EPS) this.#fovVelocity = 0

    if (this.#fovVelocity !== 0) next = MathUtils.clamp(next + this.#fovVelocity * delta, this.minFov, this.maxFov)

    const pushed = forward !== 0 || right !== 0 || up !== 0 || localUp !== 0 || widen !== 0

    if (this.#fovBefore >= 0 && !pushed && !flying) {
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

    if (this.#moved || lastPosition.distanceToSquared(camera.position) > EPS || camera.fov !== fov) {
      this.#moved = false
      this.dispatchEvent(CHANGE)
    }
  }

  #key(on: boolean, name: keyof UEControlsKeys, alsoOn = false, ...also: (string | null)[]) {
    if (on && this.keys[name].some((code) => this.#pressed.has(code))) return 1
    if (alsoOn && also.some((code) => code !== null && this.#pressed.has(code))) return 1
    return 0
  }

  #changeSpeed(deltaY: number) {
    const step = deltaY < 0 ? this.speedStep : -this.speedStep
    this.speed = MathUtils.clamp(this.speed * (1 + step), this.minSpeed, this.maxSpeed)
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
    if (!this.enableKeys || this.holdToFly || this.#modified) return false
    return MOVING.some((name) => this.#key(true, name) === 1) || ARROWS.some((code) => this.#pressed.has(code))
  }

  #rotate(yaw: number, pitch: number) {
    euler.setFromQuaternion(this.object.quaternion)
    euler.y += yaw
    euler.x += pitch
    euler.z = 0
    euler.x = Math.max(PI_2 - this.maxPolarAngle, Math.min(PI_2 - this.minPolarAngle, euler.x))
    this.object.quaternion.setFromEuler(euler)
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

  #onKeyDown = (event: KeyboardEvent) => {
    if (!this.enabled) return
    this.#pressed.add(event.code)
    this.#modified = event.altKey || event.ctrlKey || event.metaKey || event.shiftKey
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
    element.setPointerCapture(event.pointerId)
    if (event.button === 2) void element.requestPointerLock?.()
  }

  #onPointerMove = (event: PointerEvent) => {
    this.#buttons = event.buttons // a second button comes as a move, not a down
    if (!this.enabled || this.#buttons === 0) return

    const left = (this.#buttons & 1) !== 0
    const right = (this.#buttons & 2) !== 0
    const middle = (this.#buttons & 4) !== 0
    const x = event.movementX
    const y = -event.movementY // up the screen is positive
    const step = this.dragSpeed * this.speed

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
      this.#rotate(-x * this.lookSpeed, y * this.lookSpeed)
    }

    this.#dispatchIfMoved()
  }

  #onPointerUp = (event: PointerEvent) => {
    const element = this.domElement as HTMLElement
    this.#buttons = event.buttons
    if (element.hasPointerCapture(event.pointerId)) element.releasePointerCapture(event.pointerId)
    if (event.button === 2 && element.ownerDocument.pointerLockElement === element)
      element.ownerDocument.exitPointerLock()
  }

  #onWheel = (event: WheelEvent) => {
    if (!this.enabled) return
    event.preventDefault()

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
      this.object.getWorldDirection(forwardOf)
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
