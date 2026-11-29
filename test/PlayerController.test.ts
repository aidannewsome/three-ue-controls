import { BoxGeometry, Mesh, PerspectiveCamera, PlaneGeometry } from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { afterEach, describe, expect, test } from 'vitest'
import { Character, PlayerController, SpectatorPawn } from '../src/index.js'

const FRAME = 1 / 60

let canvas: HTMLCanvasElement // where the keys go, as the controls listen on their element

const setUp = () => {
  const camera = new PerspectiveCamera(60, 16 / 9)
  const spectator = new SpectatorPawn()
  spectator.add(camera)
  canvas = document.createElement('canvas')
  const controls = new PlayerController(spectator, canvas)
  return { camera, spectator, canvas, controls }
}

const press = (code: string) => canvas.dispatchEvent(new KeyboardEvent('keydown', { code, cancelable: true }))
const release = (code: string) => canvas.dispatchEvent(new KeyboardEvent('keyup', { code }))
const run = (controls: PlayerController, seconds: number) => {
  for (let t = 0; t < seconds; t += FRAME) controls.update(FRAME)
}
const hold = (controls: PlayerController, code: string, seconds: number) => {
  press(code)
  run(controls, seconds)
  release(code)
}

// Accelerating each frame, then damping, the two balance at this speed: about 17 m/s at 60 frames a second.
const topSpeed = (pawn: SpectatorPawn) => (pawn.speed * pawn.acceleration * (1 - pawn.damping * FRAME)) / pawn.damping

let controls: PlayerController | undefined
afterEach(() => controls?.dispose())

describe('a spectator', () => {
  test('W flies forward, easing up to its top speed', () => {
    const set = setUp()
    controls = set.controls
    press('KeyW')
    run(controls, 2)
    expect(set.spectator.position.z).toBeLessThan(0) // a camera looks down -z
    expect(set.spectator.velocity.length()).toBeCloseTo(topSpeed(set.spectator), 1)
    release('KeyW')
  })

  test('let go, it glides to a stop', () => {
    const set = setUp()
    controls = set.controls
    hold(controls, 'KeyW', 1)
    run(controls, 3)
    expect(set.spectator.velocity.length()).toBe(0)
  })

  test('speed scales the top speed', () => {
    const set = setUp()
    controls = set.controls
    set.spectator.speed = 2
    press('KeyD')
    run(controls, 2)
    expect(set.spectator.velocity.x).toBeCloseTo(topSpeed(set.spectator), 1)
    release('KeyD')
  })

  test('a key held with a modifier does nothing, leaving shortcuts alone', () => {
    const set = setUp()
    controls = set.controls
    canvas.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyW', metaKey: true }))
    run(controls, 1)
    release('KeyW')
    expect(set.spectator.position.length()).toBe(0)
  })

  test('holdToFly: letter keys need a button held, arrows never do', () => {
    const set = setUp()
    controls = set.controls
    controls.holdToFly = true
    hold(controls, 'KeyW', 1)
    expect(set.spectator.position.length()).toBe(0)
    hold(controls, 'ArrowUp', 1)
    expect(set.spectator.position.z).toBeLessThan(0)
  })

  test('a key remapped moves it', () => {
    const set = setUp()
    controls = set.controls
    set.spectator.mappings = [{ key: 'KeyI', action: 'MoveForward', scale: 1 }]
    hold(controls, 'KeyW', 1)
    expect(set.spectator.position.length()).toBe(0)
    hold(controls, 'KeyI', 1)
    expect(set.spectator.position.z).toBeLessThan(0)
  })

  test('change fires when it moves, not when it stands still', () => {
    const set = setUp()
    controls = set.controls
    let changes = 0
    controls.addEventListener('change', () => changes++)
    run(controls, 1)
    expect(changes).toBe(0)
    hold(controls, 'KeyW', 0.1)
    expect(changes).toBeGreaterThan(0)
  })

  test('Z widens the field of view, and it springs back once let go', () => {
    const set = setUp()
    controls = set.controls
    const before = set.camera.fov
    press('KeyZ')
    run(controls, 0.5)
    expect(set.camera.fov).toBeGreaterThan(before)
    release('KeyZ')
    run(controls, 2)
    expect(set.camera.fov).toBeCloseTo(before, 5)
  })

  test('a scroll moves forward without changing the speed', () => {
    const set = setUp()
    controls = set.controls
    set.canvas.dispatchEvent(new WheelEvent('wheel', { deltaY: -100, cancelable: true }))
    expect(set.spectator.position.z).toBeCloseTo(-controls.wheelStep)
    expect(set.spectator.speed).toBe(1)
  })

  test('a scroll while a movement key is held changes the speed instead', () => {
    const set = setUp()
    controls = set.controls
    press('KeyW')
    set.canvas.dispatchEvent(new WheelEvent('wheel', { deltaY: -100, cancelable: true }))
    release('KeyW')
    expect(set.spectator.speed).toBeCloseTo(1 + controls.speedStep)
  })
})

describe('a character', () => {
  const possessCharacter = (character = new Character()) => {
    const set = setUp()
    controls = set.controls
    character.position.set(0, 5, 0)
    character.add(set.camera)
    controls.possess(character)
    return { ...set, character }
  }

  test('falls to the floor and stands with its eyes at eye height', () => {
    const { character } = possessCharacter()
    run(controls!, 3)
    expect(character.movementMode).toBe('walking')
    expect(character.position.y).toBeCloseTo(character.eyeHeight)
  })

  test('walks level at its walking speed, even looking down', () => {
    const { character } = possessCharacter()
    run(controls!, 2)
    character.addLookInput(0, -1.2)
    press('KeyW')
    run(controls!, 3)
    expect(character.velocity.length()).toBeCloseTo(character.maxWalkSpeed, 1)
    expect(character.position.y).toBeCloseTo(character.eyeHeight)
    release('KeyW')
  })

  test('jumps from the floor, and lands', () => {
    const { character } = possessCharacter()
    run(controls!, 2)
    press('Space')
    run(controls!, 0.2)
    expect(character.position.y).toBeGreaterThan(character.eyeHeight + 0.3)
    release('Space')
    run(controls!, 2)
    expect(character.movementMode).toBe('walking')
  })

  // A floor, a wall at x = 3, a 15 cm kerb from z = -3 and a 1 m block from z = 3, one mesh.
  const world = () => {
    const box = (w: number, h: number, d: number, x: number, z: number) =>
      new BoxGeometry(w, h, d).translate(x, h / 2, z)
    const solid = mergeGeometries([
      new PlaneGeometry(100, 100).rotateX(-Math.PI / 2),
      box(1, 3, 100, 3.5, 0), // wall
      box(2, 0.15, 6, 0, -6), // kerb
      box(2, 1, 6, 0, 6), // block
    ])
    return new Mesh(solid)
  }

  test('slides along a wall walked into at an angle, never through it', () => {
    const { character } = possessCharacter(new Character({ world: world() }))
    run(controls!, 2)
    character.addLookInput(-Math.PI / 4, 0) // facing between -z and +x, into the wall
    hold(controls!, 'KeyW', 2)
    expect(character.position.x).toBeLessThanOrEqual(3 - character.capsuleRadius + 0.01)
    expect(character.position.z).toBeLessThan(-2) // still went on, along it
  })

  test('steps up a kerb', () => {
    const { character } = possessCharacter(new Character({ world: world() }))
    run(controls!, 2)
    hold(controls!, 'KeyW', 1.5) // toward -z
    expect(character.position.z).toBeLessThan(-3.5)
    expect(character.position.y).toBeCloseTo(0.15 + character.eyeHeight, 1)
    expect(character.movementMode).toBe('walking')
  })

  test("doesn't step up a block higher than a step", () => {
    const { character } = possessCharacter(new Character({ world: world() }))
    run(controls!, 2)
    hold(controls!, 'KeyS', 1.5) // toward +z
    expect(character.position.z).toBeLessThanOrEqual(3 - character.capsuleRadius + 0.01)
    expect(character.position.y).toBeCloseTo(character.eyeHeight, 1)
  })

  test('walks off the edge of the kerb and falls back to the floor', () => {
    const { character } = possessCharacter(new Character({ world: world() }))
    character.position.set(0, 3, -6)
    run(controls!, 2)
    expect(character.position.y).toBeCloseTo(0.15 + character.eyeHeight, 1)
    hold(controls!, 'KeyD', 1.5) // off its side at x = 1
    run(controls!, 1)
    expect(character.position.y).toBeCloseTo(character.eyeHeight, 1)
  })

  test('a scroll does nothing', () => {
    const { character, canvas } = possessCharacter()
    run(controls!, 2)
    const before = character.position.clone()
    canvas.dispatchEvent(new WheelEvent('wheel', { deltaY: -100, cancelable: true }))
    expect(character.position).toEqual(before)
  })
})

test('a mapped key is kept from scrolling the page, and others pass', () => {
  controls = setUp().controls
  const arrow = new KeyboardEvent('keydown', { code: 'ArrowDown', cancelable: true })
  const tab = new KeyboardEvent('keydown', { code: 'Tab', cancelable: true })
  canvas.dispatchEvent(arrow)
  canvas.dispatchEvent(tab)
  expect(arrow.defaultPrevented).toBe(true)
  expect(tab.defaultPrevented).toBe(false)
})

test('dispose stops listening', () => {
  const set = setUp()
  set.controls.dispose()
  hold(set.controls, 'KeyW', 1)
  expect(set.spectator.position.length()).toBe(0)
})
