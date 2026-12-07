export type TransitionMode = 'cut' | 'fade';

export type FramingCommandType =
  | 'back'
  | 'forward'
  | 'up'
  | 'down'
  | 'left'
  | 'right'
  | 'perfect';

export interface FramingCommandOption {
  id: FramingCommandType;
  label: string;
  shortLabel: string;
}

export const FRAMING_COMMANDS: FramingCommandOption[] = [
  { id: 'back', label: 'Recule un peu', shortLabel: 'Reculer' },
  { id: 'forward', label: 'Avance', shortLabel: 'Avancer' },
  { id: 'up', label: 'Monte la caméra', shortLabel: 'Monter' },
  { id: 'down', label: 'Descends un peu', shortLabel: 'Descendre' },
  { id: 'left', label: 'Tourne à gauche', shortLabel: 'Gauche' },
  { id: 'right', label: 'Tourne à droite', shortLabel: 'Droite' },
  { id: 'perfect', label: 'Parfait, ne bouge plus !', shortLabel: 'Parfait' },
];

export interface UserAccount {
  id: string;
  email: string;
  name: string;
  createdAt: string;
  trialEndsAt: string;
  plan: 'trial' | 'active';
  exportsUsed: number;
  maxTrialExports: number;
  cardLast4?: string;
  renewalDate?: string;
}

export interface InvoiceRecord {
  id: string;
  userId: string;
  date: string;
  amountEur: number;
  description: string;
  status: 'Payée';
  reference: string;
}

export interface CameraPreset {
  cameraName: string;
  ghostDataUrl: string;
  updatedAt: string;
}

export interface MediaProject {
  id: string;
  userId: string;
  title: string;
  durationSec: number;
  createdAt: string;
  format: '16:9' | '9:16';
  trimStart: number;
  trimEnd: number;
  lowerThirdText: string;
  speed: 1 | 1.25 | 1.5;
  sourceType: 'recording' | 'import';
}

export interface RtmpPlatformConfig {
  enabled: boolean;
  url: string;
  key: string;
}

export interface RtmpConfigs {
  youtube: RtmpPlatformConfig;
  facebook: RtmpPlatformConfig;
  tiktok: RtmpPlatformConfig;
}

export interface CameraSource {
  id: string;
  name: string;
  kind: 'demo' | 'mobile' | 'webcam';
  socketId?: string;
  stream: MediaStream;
  connectedAt: string;
  framingGuide: boolean;
  ghostDataUrl?: string;
  isMuted: boolean;
  isSolo: boolean;
  volume: number; // 0 to 150
}

export interface RemoteCameraInfo {
  id: string;
  socketId: string;
  name: string;
  connectedAt: string;
  framingGuide: boolean;
  ghostDataUrl?: string;
}
