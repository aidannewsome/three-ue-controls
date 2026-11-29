// Unreal's Enhanced Input, kept small: a mapping links a key to an action, a context is a pawn's set of them.

export type InputAction = 'MoveForward' | 'MoveRight' | 'MoveUp' | 'MoveLocalUp' | 'Zoom' | 'Jump'

export interface InputMapping {
  /** `KeyboardEvent.code`. */
  key: string
  action: InputAction
  /** -1 for the opposite way, as S is backward. */
  scale: number
}

export type InputMappingContext = InputMapping[]
