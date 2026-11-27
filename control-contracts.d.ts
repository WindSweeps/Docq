export interface TimeStage {
  id: string
  label: string
  tStartUs: number
  durationUs: number
  visualWeight: number
  collapsed: boolean
}

export interface CausalAnchor {
  parentNodeId: string
  referenceEdge: 'START' | 'END'
  offsetUs: number
}

export type RampLaw = 'STEP' | 'LINEAR' | 'EXPONENTIAL' | 'MIN_JERK'

export interface SequenceNode {
  id: string
  channelId: string
  stageId: string
  offsetUs: number
  anchor: CausalAnchor | null
  resolvedStartUs: number
  durationUs: number
  law: RampLaw
  vStart: number
  vEnd: number
  tauUs?: number
  dacSampleStepUs?: number
}

export interface Sequence {
  species: 'Rb-87' | 'Sr-88' | 'Yb-171'
  stages: TimeStage[]
  nodes: Record<string, SequenceNode>
}

export interface ActiveHardwareEpoch {
  epochId: number
  compiledAtMs: number
  sequence: Sequence
}

export interface StagedNextEpoch extends ActiveHardwareEpoch {
  fpgaVerified: true
}

export interface SequenceStoreState {
  readonly isDirty: boolean
  activeHardwareEpoch: ActiveHardwareEpoch
  stagedNextEpoch: StagedNextEpoch | null
  draftWorkingCopy: Sequence
}

export type OverrideMode = 'FOLLOW_SEQ' | 'HOLD_ON' | 'HOLD_OFF'

export interface ChannelOverrideState {
  requestedMode: OverrideMode
  hardwareMode: OverrideMode
}

export type RoiLockStatus = 'MANUAL_PREVIEW' | 'CAPTURING' | 'LOCKED' | 'LOST_TARGET'
export type InterlockStatus = 'CLOSED_OK' | 'UNACK_OPEN_FAULT' | 'ACK_OPEN_FAULT'

export interface ShotRecord {
  id: number
  epochId: number
  sequence: Sequence
  finished: number
  attenuation: number
  rms: number
  power: number
  probeEnabled?: boolean
  cameraEnabled?: boolean
}
