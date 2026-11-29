import { PerspectiveCamera } from 'three'
import { afterEach, describe, expect, test } from 'vitest'
import { UEControls } from '../src/UEControls.js'

const FRAME = 1 / 60

const setUp = () => {
  const camera = new PerspectiveCamera(60, 16 / 9)
  const canvas = document.createElement('canvas')
  const controls = new UEControls(camera, canvas)
  return { camera, canvas, controls }
}

const press = (code: string) => window.dispatchEvent(new KeyboardEvent('keydown', { code }))
const release = (code: string) => window.dispatchEvent(new KeyboardEvent('keyup', { code }))
// Accelerating each frame, then damping, the two balance at this speed: about 17 m/s at 60 frames a second.
const topSpeed = (controls: UEControls) =>
  (controls.speed * controls.acceleration * (1 - controls.damping * FRAME)) / controls.damping
const run = (controls: UEControls, seconds: number) => {
  for (let t = 0; t < seconds; t += FRAME) controls.update(FRAME)
}

let controls: UEControls | undefined
afterEach(() => controls?.dispose())

describe('moving', () => {
  test('W moves forward, easing up to its top speed', () => {
    const set = setUp()
    controls = set.controls
    press('KeyW')
    run(controls, 2)
    release('KeyW')
    expect(set.camera.position.z).toBeLessThan(0) // a camera looks down -z
    expect(controls.velocity.length()).toBeCloseTo(topSpeed(controls), 1)
  })

  test('let go, it glides to a stop', () => {
    const set = setUp()
    controls = set.controls
    press('KeyW')
    run(controls, 1)
    release('KeyW')
    run(controls, 3)
    expect(controls.velocity.length()).toBe(0)
  })

  test('speed scales the top speed', () => {
    const set = setUp()
    controls = set.controls
    controls.speed = 2
    press('KeyD')
    run(controls, 2)
    release('KeyD')
    expect(controls.velocity.x).toBeCloseTo(topSpeed(controls), 1)
    expect(topSpeed(controls)).toBeCloseTo(33.3, 1)
  })

  test('a key held with a modifier does nothing, leaving shortcuts alone', () => {
    const set = setUp()
    controls = set.controls
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyW', metaKey: true }))
    run(controls, 1)
    release('KeyW')
    expect(set.camera.position.length()).toBe(0)
  })

  test('holdToFly: letter keys need a button held, arrows never do', () => {
    const set = setUp()
    controls = set.controls
    controls.holdToFly = true
    press('KeyW')
    run(controls, 1)
    release('KeyW')
    expect(set.camera.position.length()).toBe(0)
    press('ArrowUp')
    run(controls, 1)
    release('ArrowUp')
    expect(set.camera.position.z).toBeLessThan(0)
  })

  test('change fires when the camera moves, not when it stands still', () => {
    const set = setUp()
    controls = set.controls
    let changes = 0
    controls.addEventListener('change', () => changes++)
    run(controls, 1)
    expect(changes).toBe(0)
    press('KeyW')
    run(controls, 0.1)
    release('KeyW')
    expect(changes).toBeGreaterThan(0)
  })
})

describe('field of view', () => {
  test('Z widens it, and it springs back once let go', () => {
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
})

describe('scrolling', () => {
  test('a scroll moves forward without changing the speed', () => {
    const set = setUp()
    controls = set.controls
    set.canvas.dispatchEvent(new WheelEvent('wheel', { deltaY: -100, cancelable: true }))
    expect(set.camera.position.z).toBeCloseTo(-controls.wheelStep)
    expect(controls.speed).toBe(1)
  })

  test('a scroll while a movement key is held changes the speed instead', () => {
    const set = setUp()
    controls = set.controls
    press('KeyW')
    set.canvas.dispatchEvent(new WheelEvent('wheel', { deltaY: -100, cancelable: true }))
    release('KeyW')
    expect(controls.speed).toBeCloseTo(1 + controls.speedStep)
  })
})

test('dispose stops listening', () => {
  const set = setUp()
  set.controls.dispose()
  press('KeyW')
  run(set.controls, 1)
  release('KeyW')
  expect(set.camera.position.length()).toBe(0)
})
