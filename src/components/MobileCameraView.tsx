import { useCallback, useEffect, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Camera,
  CheckCircle2,
  Eye,
  EyeOff,
  Grid,
  MoveLeft,
  MoveRight,
  RefreshCw,
  Sun,
  Video,
} from 'lucide-react';

interface MobileCameraViewProps {
  roomCode: string;
  embedded?: boolean;
  onExit?: () => void;
}

interface CueBanner {
  command: string;
  label: string;
  timestamp: number;
}

const RTC_CONFIG: RTCConfiguration = {
  iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
};

export default function MobileCameraView({
  roomCode,
  embedded = false,
  onExit,
}: MobileCameraViewProps) {
  const [cameraName, setCameraName] = useState('Caméra Face');
  const [step, setStep] = useState<'setup' | 'live'>('setup');
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('environment');
  const [error, setError] = useState<string | null>(null);
  const [connecting, setConnecting] = useState(false);

  const [cameraId, setCameraId] = useState<string | null>(null);
  const [programCameraId, setProgramCameraId] = useState<string | null>(null);
  const [isRecording, setIsRecording] = useState(false);
  const [framingGuide, setFramingGuide] = useState(true);
  const [ghostDataUrl, setGhostDataUrl] = useState<string | undefined>(undefined);
  const [showGhost, setShowGhost] = useState(true);
  const [wakeLockActive, setWakeLockActive] = useState(false);
  const [activeCue, setActiveCue] = useState<CueBanner | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const socketRef = useRef<Socket | null>(null);
  const peerRef = useRef<RTCPeerConnection | null>(null);
  const wakeLockRef = useRef<WakeLockSentinel | null>(null);
  const hostSocketIdRef = useRef<string | null>(null);

  const playChime = useCallback((isPerfect: boolean) => {
    try {
      const ctx = new AudioContext();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(isPerfect ? 880 : 660, ctx.currentTime);
      if (isPerfect) {
        osc.frequency.setValueAtTime(1174.66, ctx.currentTime + 0.09);
      }
      gain.gain.setValueAtTime(0.08, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.28);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.3);
      window.setTimeout(() => void ctx.close(), 400);
    } catch {
      // ignore if browser blocks audio
    }
  }, []);

  const acquireWakeLock = useCallback(async () => {
    try {
      if ('wakeLock' in navigator) {
        wakeLockRef.current = await navigator.wakeLock.request('screen');
        setWakeLockActive(true);
        wakeLockRef.current.addEventListener('release', () => {
          setWakeLockActive(false);
        });
      }
    } catch {
      setWakeLockActive(false);
    }
  }, []);

  const establishPeerOffer = useCallback(async (targetHostSocketId: string) => {
    const socket = socketRef.current;
    const stream = streamRef.current;
    if (!socket || !stream || !targetHostSocketId) return;

    hostSocketIdRef.current = targetHostSocketId;
    if (peerRef.current) {
      peerRef.current.close();
    }

    const pc = new RTCPeerConnection(RTC_CONFIG);
    peerRef.current = pc;

    stream.getTracks().forEach((track) => {
      pc.addTrack(track, stream);
    });

    pc.onicecandidate = (e) => {
      if (e.candidate) {
        socket.emit('webrtc:ice-candidate', {
          targetSocketId: targetHostSocketId,
          candidate: e.candidate.toJSON(),
        });
      }
    };

    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    socket.emit('webrtc:offer', {
      targetSocketId: targetHostSocketId,
      sdp: pc.localDescription,
      cameraName: cameraName.trim(),
    });
  }, [cameraName]);

  const startCamera = async (desiredFacing: 'user' | 'environment' = facingMode) => {
    setError(null);
    setConnecting(true);
    try {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: desiredFacing,
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
        audio: true,
      });
      streamRef.current = stream;
      await acquireWakeLock();

      if (step === 'setup') {
        const socket = io();
        socketRef.current = socket;

        socket.on('connect', () => {
          socket.emit('cam:join', {
            roomCode,
            name: cameraName.trim() || 'Caméra Mobile',
          });
        });

        socket.on(
          'cam:joined',
          async (payload: {
            cameraId: string;
            programCameraId: string | null;
            isRecording: boolean;
            framingGuide: boolean;
            ghostDataUrl?: string;
            hostSocketId: string | null;
          }) => {
            setCameraId(payload.cameraId);
            setProgramCameraId(payload.programCameraId);
            setIsRecording(payload.isRecording);
            setFramingGuide(payload.framingGuide);
            if (payload.ghostDataUrl) setGhostDataUrl(payload.ghostDataUrl);
            if (payload.hostSocketId) {
              await establishPeerOffer(payload.hostSocketId);
            }
          },
        );

        socket.on('room:state', async (payload: { hostSocketId?: string }) => {
          if (payload.hostSocketId) {
            await establishPeerOffer(payload.hostSocketId);
          }
        });

        socket.on(
          'webrtc:offer',
          async (payload: { fromSocketId: string; sdp: RTCSessionDescriptionInit }) => {
            // Host initiated reconnection request
            hostSocketIdRef.current = payload.fromSocketId;
            await establishPeerOffer(payload.fromSocketId);
          },
        );

        socket.on(
          'webrtc:answer',
          async (payload: { sdp: RTCSessionDescriptionInit }) => {
            if (peerRef.current && payload.sdp) {
              await peerRef.current.setRemoteDescription(new RTCSessionDescription(payload.sdp));
            }
          },
        );

        socket.on(
          'webrtc:ice-candidate',
          async (payload: { candidate: RTCIceCandidateInit }) => {
            if (peerRef.current && payload.candidate) {
              try {
                await peerRef.current.addIceCandidate(new RTCIceCandidate(payload.candidate));
              } catch {
                // ignore stale ice candidate
              }
            }
          },
        );

        socket.on(
          'tally:update',
          (payload: { programCameraId: string | null; isRecording: boolean }) => {
            setProgramCameraId(payload.programCameraId);
            setIsRecording(payload.isRecording);
          },
        );

        socket.on('cam:framing-command', (payload: CueBanner) => {
          setActiveCue(payload);
          playChime(payload.command === 'perfect');
          window.setTimeout(() => {
            setActiveCue((curr) => (curr?.timestamp === payload.timestamp ? null : curr));
          }, 4200);
        });

        socket.on('cam:guide-update', (payload: { enabled: boolean }) => {
          setFramingGuide(payload.enabled);
        });

        socket.on('cam:ghost-update', (payload: { ghostDataUrl: string }) => {
          setGhostDataUrl(payload.ghostDataUrl);
          setShowGhost(true);
        });

        setStep('live');
      } else if (hostSocketIdRef.current && peerRef.current) {
        // Replace tracks on flip camera
        const senders = peerRef.current.getSenders();
        const videoTrack = stream.getVideoTracks()[0];
        const videoSender = senders.find((s) => s.track?.kind === 'video');
        if (videoSender && videoTrack) {
          await videoSender.replaceTrack(videoTrack);
        }
      }
    } catch {
      setError(
        "Impossible d'accéder à la caméra ou au micro. Vérifiez les autorisations de votre navigateur.",
      );
    } finally {
      setConnecting(false);
    }
  };

  useEffect(() => {
    if (step === 'live' && videoRef.current && streamRef.current) {
      videoRef.current.srcObject = streamRef.current;
    }
  }, [step, facingMode]);

  useEffect(() => {
    const handleVisibility = () => {
      if (document.visibilityState === 'visible' && step === 'live') {
        void acquireWakeLock();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [step, acquireWakeLock]);

  useEffect(() => {
    return () => {
      streamRef.current?.getTracks().forEach((t) => t.stop());
      peerRef.current?.close();
      socketRef.current?.disconnect();
      void wakeLockRef.current?.release();
    };
  }, []);

  const toggleFacing = () => {
    const next = facingMode === 'environment' ? 'user' : 'environment';
    setFacingMode(next);
    void startCamera(next);
  };

  const isOnAir = Boolean(cameraId && programCameraId === cameraId);

  const renderCueIcon = (command: string) => {
    switch (command) {
      case 'back':
        return <MoveLeft className="w-8 h-8" />;
      case 'forward':
        return <MoveRight className="w-8 h-8" />;
      case 'up':
        return <ArrowUp className="w-8 h-8" />;
      case 'down':
        return <ArrowDown className="w-8 h-8" />;
      case 'left':
        return <ArrowLeft className="w-8 h-8" />;
      case 'right':
        return <ArrowRight className="w-8 h-8" />;
      default:
        return <CheckCircle2 className="w-8 h-8 text-emerald-400" />;
    }
  };

  if (step === 'setup') {
    return (
      <div
        className={`${
          embedded ? 'h-full overflow-y-auto p-4' : 'min-h-screen p-6'
        } bg-[#0B0D12] text-slate-100 flex flex-col justify-between`}
      >
        <div className="mx-auto w-full max-w-md pt-6 space-y-6">
          <div className="flex items-center justify-between">
            <span className="font-display text-xl font-bold text-white">StudioLive</span>
            <span className="font-mono-tabular text-xs text-blue-400">Salle {roomCode}</span>
          </div>

          <div className="rounded-2xl border border-slate-800 bg-[#13161E] p-6 space-y-5">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-xl bg-blue-600/20 text-blue-400 flex items-center justify-center">
                <Camera className="w-6 h-6" />
              </div>
              <div>
                <h1 className="font-display text-lg font-bold text-white">
                  Transformer ce téléphone en caméra
                </h1>
                <p className="text-xs text-slate-400">
                  Aucune installation requise · Écran maintenu allumé
                </p>
              </div>
            </div>

            {error && (
              <div className="rounded-lg border border-red-500/40 bg-red-500/10 p-3 text-xs text-red-300">
                {error}
              </div>
            )}

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                Nom de cette caméra
              </label>
              <input
                type="text"
                value={cameraName}
                onChange={(e) => setCameraName(e.target.value)}
                placeholder="Ex. Caméra Face, Angle Côté..."
                className="w-full min-h-[44px] rounded-xl border border-slate-700 bg-[#0B0D12] px-4 py-2.5 text-sm text-white focus:border-blue-500 focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setFacingMode('environment')}
                className={`min-h-[44px] rounded-xl border text-xs font-semibold transition-colors cursor-pointer ${
                  facingMode === 'environment'
                    ? 'border-blue-500 bg-blue-600/20 text-white'
                    : 'border-slate-700 bg-[#0B0D12] text-slate-400'
                }`}
              >
                Caméra arrière
              </button>
              <button
                type="button"
                onClick={() => setFacingMode('user')}
                className={`min-h-[44px] rounded-xl border text-xs font-semibold transition-colors cursor-pointer ${
                  facingMode === 'user'
                    ? 'border-blue-500 bg-blue-600/20 text-white'
                    : 'border-slate-700 bg-[#0B0D12] text-slate-400'
                }`}
              >
                Caméra frontale
              </button>
            </div>

            <button
              type="button"
              disabled={connecting}
              onClick={() => startCamera(facingMode)}
              className="w-full min-h-[48px] rounded-xl bg-blue-600 text-sm font-semibold text-white hover:bg-blue-500 transition-colors flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
            >
              <Video className="w-4 h-4" />
              {connecting ? 'Connexion à la régie...' : 'Activer la caméra et rejoindre'}
            </button>

            {onExit && (
              <button
                type="button"
                onClick={onExit}
                className="w-full min-h-[44px] rounded-xl border border-slate-800 text-xs font-medium text-slate-400 hover:text-white cursor-pointer"
              >
                Retour à la régie ordinateur
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      className={`${
        embedded ? 'relative h-full w-full rounded-xl' : 'fixed inset-0'
      } bg-black select-none overflow-hidden border-[8px] transition-colors duration-200 ${
        isOnAir ? 'border-red-600' : 'border-emerald-500'
      }`}
    >
      {/* Fullscreen Live Camera Preview */}
      <video
        ref={videoRef}
        autoPlay
        playsInline
        muted
        className={`h-full w-full object-cover ${facingMode === 'user' ? '-scale-x-100' : ''}`}
      />

      {/* Memorized Ghost Overlay */}
      {showGhost && ghostDataUrl && (
        <img
          src={ghostDataUrl}
          alt="Calque fantôme de cadrage mémorisé"
          className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-35 mix-blend-screen"
        />
      )}

      {/* Assistant Cadrage: Rule of Thirds + Face/Bust Framing Guide */}
      {framingGuide && (
        <div className="pointer-events-none absolute inset-0">
          {/* Rule of Thirds lines */}
          <div className="absolute inset-y-0 left-1/3 w-px bg-white/25" />
          <div className="absolute inset-y-0 left-2/3 w-px bg-white/25" />
          <div className="absolute inset-x-0 top-1/3 h-px bg-white/25" />
          <div className="absolute inset-x-0 top-2/3 h-px bg-white/25" />

          {/* Face / Bust Guide SVG */}
          <svg
            viewBox="0 0 400 300"
            className="absolute inset-0 h-full w-full opacity-55"
            preserveAspectRatio="xMidYMid meet"
          >
            <ellipse
              cx="200"
              cy="102"
              rx="36"
              ry="46"
              fill="none"
              stroke="#38BDF8"
              strokeWidth="1.5"
              strokeDasharray="5 4"
            />
            <path
              d="M 118 250 C 118 188, 152 162, 200 162 C 248 162, 282 188, 282 250"
              fill="none"
              stroke="#38BDF8"
              strokeWidth="1.5"
              strokeDasharray="5 4"
            />
          </svg>
        </div>
      )}

      {/* Top Tally Header (compact, <=15% height) */}
      <div className="absolute top-3 inset-x-3 flex items-center justify-between gap-3">
        <div
          className={`rounded-lg px-3.5 py-2 text-xs font-bold tracking-wide text-white shadow-lg flex items-center gap-2 ${
            isOnAir ? 'bg-red-600' : 'bg-emerald-600'
          }`}
        >
          <span>{isOnAir ? "À L'ANTENNE" : 'EN ATTENTE'}</span>
          {isRecording && isOnAir && <span className="font-mono-tabular">· REC</span>}
        </div>

        <div className="rounded-lg bg-black/70 backdrop-blur-md px-3 py-2 text-xs font-medium text-white flex items-center gap-2">
          <span>{cameraName}</span>
          {wakeLockActive && <Sun className="w-3.5 h-3.5 text-amber-400" />}
        </div>
      </div>

      {/* Director Visual Cue Overlay */}
      {activeCue && (
        <div className="pointer-events-none absolute inset-x-4 top-1/2 -translate-y-1/2 flex justify-center">
          <div
            className={`rounded-2xl px-6 py-5 shadow-2xl border-2 flex flex-col items-center text-center gap-2 backdrop-blur-md ${
              activeCue.command === 'perfect'
                ? 'bg-emerald-950/90 border-emerald-400 text-white'
                : 'bg-slate-950/90 border-amber-400 text-white'
            }`}
          >
            {renderCueIcon(activeCue.command)}
            <p className="font-display text-2xl sm:text-3xl font-bold tracking-tight">
              {activeCue.label}
            </p>
            <p className="text-xs text-slate-300">Consigne de la régie</p>
          </div>
        </div>
      )}

      {/* Bottom Touch Controls */}
      <div className="absolute bottom-3 inset-x-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setFramingGuide((v) => !v)}
            className={`min-h-[44px] min-w-[44px] rounded-xl px-3 flex items-center gap-1.5 text-xs font-semibold backdrop-blur-md cursor-pointer ${
              framingGuide ? 'bg-blue-600 text-white' : 'bg-black/70 text-slate-200'
            }`}
          >
            <Grid className="w-4 h-4" />
            <span className="hidden sm:inline">Repères</span>
          </button>

          {ghostDataUrl && (
            <button
              type="button"
              onClick={() => setShowGhost((v) => !v)}
              className={`min-h-[44px] min-w-[44px] rounded-xl px-3 flex items-center gap-1.5 text-xs font-semibold backdrop-blur-md cursor-pointer ${
                showGhost ? 'bg-amber-500 text-slate-950' : 'bg-black/70 text-slate-200'
              }`}
            >
              {showGhost ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
              <span className="hidden sm:inline">Fantôme</span>
            </button>
          )}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={toggleFacing}
            className="min-h-[44px] rounded-xl bg-black/75 backdrop-blur-md px-3.5 text-xs font-semibold text-white flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className="w-4 h-4" />
            Inverser
          </button>

          {onExit && (
            <button
              type="button"
              onClick={onExit}
              className="min-h-[44px] rounded-xl bg-red-600/90 px-3.5 text-xs font-semibold text-white cursor-pointer"
            >
              Quitter
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
