# three-ue-controls

Camera controls for three.js that work like Unreal Engine's: fly around as in the editor's viewport, or walk as a character.

**[Demo](https://aidannewsome.github.io/three-ue-controls/)**

Not affiliated with or endorsed by Epic Games. Unreal Engine is a trademark of Epic Games, Inc.

## Install

    npm install three-ue-controls

## Fly

```js
import { PlayerController, SpectatorPawn } from 'three-ue-controls'

const spectator = new SpectatorPawn()
spectator.add(camera)
scene.add(spectator)

const controls = new PlayerController(spectator, renderer.domElement)

renderer.setAnimationLoop(() => {
  timer.update()
  controls.update(timer.getDelta())
  renderer.render(scene, camera)
})
```

## Walk

```js
import { Character } from 'three-ue-controls'

const character = new Character({ world: [ground, buildings] }) // what it can't walk through
character.position.set(0, character.eyeHeight, 0)
character.add(camera)
scene.add(character)

controls.possess(character)
```

A character slides along walls, steps up kerbs and stairs, walks up slopes and falls off edges. For a physics engine or a large scene, pass your own `sweep` instead of `world`.

## Controls

| Input                            | Flying                | Walking       |
| -------------------------------- | --------------------- | ------------- |
| Drag                             | Look                  | Look          |
| W A S D, arrow keys              | Move                  | Walk          |
| E, Q                             | Up, down              |               |
| Space                            |                       | Jump          |
| Z, C                             | Field of view         | Field of view |
| Scroll                           | Move forward and back |               |
| Scroll with a button or key held | Speed                 |               |
| Middle drag                      | Pan                   |               |

Keys go to the element while it has focus, which a click gives it, so typing elsewhere on the page doesn't move anything. Every setting is a property with Unreal's name, described in its types. Keys are remapped through each pawn's `mappings`.

## License

MIT
