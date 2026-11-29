import * as THREE from 'three'
import { Character, PlayerController, SpectatorPawn } from 'three-ue-controls'

const renderer = new THREE.WebGLRenderer({ antialias: true })
renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
renderer.setSize(innerWidth, innerHeight)
document.body.append(renderer.domElement)

const scene = new THREE.Scene()
scene.background = new THREE.Color('#d8dde0')
scene.add(new THREE.HemisphereLight('#ffffff', '#888888', 3))

// Blocks at real scale, in metres.
const ground = new THREE.Mesh(
  new THREE.PlaneGeometry(1000, 1000).rotateX(-Math.PI / 2),
  new THREE.MeshLambertMaterial({ color: '#b8b6ae' }),
)
const buildings = new THREE.InstancedMesh(
  new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0),
  new THREE.MeshLambertMaterial({ color: '#ece8e0' }),
  100,
)
const box = new THREE.Matrix4()
for (let i = 0; i < 100; i++) {
  const height = 4 + ((i * 37) % 23)
  box.makeScale(16, height, 16).setPosition(((i % 10) - 4.5) * 30, 0, (Math.floor(i / 10) - 4.5) * 30)
  buildings.setMatrixAt(i, box)
}
scene.add(ground, buildings)

const camera = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.05, 2000)

const spectator = new SpectatorPawn()
spectator.position.set(0, 60, 220)
spectator.rotation.x = -0.3
spectator.add(camera)
scene.add(spectator)

const character = new Character({ world: [ground, buildings] })
scene.add(character)

const controls = new PlayerController(spectator, renderer.domElement)

// Double-click to walk from there, Esc to fly again.
const raycaster = new THREE.Raycaster()
renderer.domElement.addEventListener('dblclick', (event) => {
  raycaster.setFromCamera(
    new THREE.Vector2((event.clientX / innerWidth) * 2 - 1, -(event.clientY / innerHeight) * 2 + 1),
    camera,
  )
  const hit = raycaster.intersectObject(ground)[0]
  if (!hit || controls.object === character) return
  character.position.copy(hit.point).y += character.eyeHeight
  character.add(camera)
  controls.possess(character)
})
addEventListener('keydown', (event) => {
  if (event.key !== 'Escape' || controls.object !== character) return
  spectator.add(camera)
  controls.possess(spectator)
})

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight
  camera.updateProjectionMatrix()
  renderer.setSize(innerWidth, innerHeight)
})

const timer = new THREE.Timer()
renderer.setAnimationLoop((time) => {
  timer.update(time)
  controls.update(timer.getDelta())
  renderer.render(scene, camera)
})
