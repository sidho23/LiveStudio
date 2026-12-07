import { useCallback, useEffect, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import {
  BookmarkCheck,
  Camera,
  Download,
  Film,
  Grid,
  Laptop,
  Plus,
  QrCode,
  Radio,
  Sliders,
  Smartphone,
  Square,
  Trash2,
  User,
  Video,
  X,
} from 'lucide-react';
import {
  FRAMING_COMMANDS,
  type CameraPreset,
  type CameraSource,
  type FramingCommandOption,
  type InvoiceRecord,
  type MediaProject,
  type RemoteCameraInfo,
  type RtmpConfigs,
  type TransitionMode,
  type UserAccount,
} from '../types';
import { DEMO_PRESETS, createDemoCameraStream, type DemoStreamHandle } from '../utils/demoCamera';
import { saveVideoBlob } from '../utils/mediaStorage';
import AccountModal from './AccountModal';
import AudioMixer from './AudioMixer';
import ConnectCameraModal from './ConnectCameraModal';
import LiveStreamConfigView from './LiveStreamConfigView';
import MediaEditorView from './MediaEditorView';
import MobileCameraView from './MobileCameraView';

interface ControlRoomProps {
  token: string;
  user: UserAccount;
  invoices: InvoiceRecord[];
  presets: CameraPreset[];
  projects: MediaProject[];
  rtmp: RtmpConfigs;
  onUserUpdated: (user: UserAccount, invoices?: InvoiceRecord[]) => void;
  onProjectsUpdated: (projects: MediaProject[]) => void;
  onRtmpUpdated: (rtmp: RtmpConfigs) => void;
  onPresetsUpdated: (presets: CameraPreset[]) => void;
  onOpenMobileSimulator: (roomCode: string) => void;
  onLogout: () => void;
}

type StudioTab = 'regie' | 'montage' | 'diffusion';

const RTC_CONFIG: RTCConfiguration = {
  iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
};

function generateRoomCode(): string {
  const num = Math.floor(1000 + Math.random() * 9000);
  return `SL-${num}`;
}

function VideoPreviewTile({ stream }: { stream: MediaStream }) {
  const ref = useRef<HTMLVideoElement | null>(null);
  useEffect(() => {
    if (ref.current) {
      ref.current.srcObject = stream;
    }
  }, [stream]);

  return (
    <video
      ref={ref}
      autoPlay
      playsInline
      muted
      className="h-full w-full object-cover"
    />
  );
}

export default function ControlRoom({
  token,
  user,
  invoices,
  presets,
  projects,
  rtmp,
  onUserUpdated,
  onProjectsUpdated,
  onRtmpUpdated,
  onPresetsUpdated,
  onOpenMobileSimulator,
  onLogout,
}: ControlRoomProps) {
  const [activeTab, setActiveTab] = useState<StudioTab>('regie');
  const [roomCode] = useState<string>(() => generateRoomCode());

  const [cameras, setCameras] = useState<CameraSource[]>([]);
  const [programId, setProgramId] = useState<string | null>(null);
  const [selectedFramingId, setSelectedFramingId] = useState<string | null>(null);
  const [transitionMode, setTransitionMode] = useState<TransitionMode>('cut');
  const [connectedPhones, setConnectedPhones] = useState<RemoteCameraInfo[]>([]);

  const [isRecording, setIsRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [masterLevel, setMasterLevel] = useState(0);
  const [lastRecordedDownload, setLastRecordedDownload] = useState<{
    url: string;
    filename: string;
  } | null>(null);

  const [showConnectModal, setShowConnectModal] = useState(false);
  const [showEmbeddedPhone, setShowEmbeddedPhone] = useState(false);
  const [showAccountModal, setShowAccountModal] = useState(false);
  const [accountLimitReason, setAccountLimitReason] = useState<string | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  // Refs for real-time Canvas Compositor, WebRTC, and Recording
  const pgmCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const videoElementsRef = useRef<Map<string, HTMLVideoElement>>(new Map());
  const demoHandlesRef = useRef<Map<string, DemoStreamHandle>>(new Map());
  const demoCountRef = useRef(0);
  const socketRef = useRef<Socket | null>(null);
  const peersRef = useRef<Map<string, RTCPeerConnection>>(new Map());

  const masterAudioStreamRef = useRef<MediaStream | null>(null);
  const masterAnalyserRef = useRef<AnalyserNode | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);
  const recordStartTimeRef = useRef<number>(0);

  // Transition state refs for 60/30fps Canvas compositor
  const activeCamIdRef = useRef<string | null>(null);
  const prevCamIdRef = useRef<string | null>(null);
  const transitionStartRef = useRef<number>(0);
  const transitionModeRef = useRef<TransitionMode>('cut');
  transitionModeRef.current = transitionMode;

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    window.setTimeout(() => {
      setToastMessage((curr) => (curr === msg ? null : curr));
    }, 3200);
  }, []);

  const daysLeft = Math.max(
    0,
    Math.ceil((new Date(user.trialEndsAt).getTime() - Date.now()) / (1000 * 60 * 60 * 24)),
  );

  // Maintain hidden <video> elements for every CameraSource so Canvas can drawImage cleanly
  useEffect(() => {
    const activeIds = new Set(cameras.map((c) => c.id));
    for (const [id, vid] of videoElementsRef.current.entries()) {
      if (!activeIds.has(id)) {
        vid.srcObject = null;
        videoElementsRef.current.delete(id);
      }
    }
    for (const cam of cameras) {
      let vid = videoElementsRef.current.get(cam.id);
      if (!vid) {
        vid = document.createElement('video');
        vid.autoplay = true;
        vid.playsInline = true;
        vid.muted = true;
        videoElementsRef.current.set(cam.id, vid);
      }
      if (vid.srcObject !== cam.stream) {
        vid.srcObject = cam.stream;
        void vid.play().catch(() => {});
      }
    }
  }, [cameras]);

  // Switch PGM camera with optional 0.5s Fade transition + Socket Tally broadcast
  const switchProgramCamera = useCallback(
    (nextId: string) => {
      if (nextId === activeCamIdRef.current) return;
      prevCamIdRef.current = activeCamIdRef.current;
      activeCamIdRef.current = nextId;
      transitionStartRef.current = performance.now();
      setProgramId(nextId);

      socketRef.current?.emit('host:switch-pgm', {
        roomCode,
        cameraId: nextId,
      });
    },
    [roomCode],
  );

  // Add Demo Camera (up to 3)
  const addDemoCamera = useCallback(() => {
    setCameras((prev) => {
      const existingDemos = prev.filter((c) => c.kind === 'demo');
      if (existingDemos.length >= 3) {
        showToast('Maximum de 3 caméras de démonstration atteint.');
        return prev;
      }
      const nextIdx = demoCountRef.current;
      demoCountRef.current += 1;
      const preset = DEMO_PRESETS[nextIdx % DEMO_PRESETS.length];
      const handle = createDemoCameraStream(nextIdx);
      const id = `demo_${Date.now()}_${nextIdx}`;
      demoHandlesRef.current.set(id, handle);

      const newCam: CameraSource = {
        id,
        name: preset.name,
        kind: 'demo',
        stream: handle.stream,
        connectedAt: new Date().toISOString(),
        framingGuide: true,
        isMuted: false,
        isSolo: false,
        volume: 100,
      };

      const nextList = [...prev, newCam];
      if (!activeCamIdRef.current) {
        activeCamIdRef.current = id;
        setProgramId(id);
        setSelectedFramingId(id);
      }
      return nextList;
    });
  }, [showToast]);

  // Initialize with 1 Demo Camera on first load so the control room is immediately testable
  useEffect(() => {
    if (cameras.length === 0 && demoCountRef.current === 0) {
      addDemoCamera();
    }
    return () => {
      demoHandlesRef.current.forEach((h) => h.cleanup());
      demoHandlesRef.current.clear();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Add Local PC Webcam
  const addLocalWebcam = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: true,
      });
      const id = `webcam_${Date.now()}`;
      const newCam: CameraSource = {
        id,
        name: 'Webcam Ordinateur',
        kind: 'webcam',
        stream,
        connectedAt: new Date().toISOString(),
        framingGuide: true,
        isMuted: false,
        isSolo: false,
        volume: 100,
      };
      setCameras((prev) => [...prev, newCam]);
      if (!activeCamIdRef.current) {
        switchProgramCamera(id);
      }
      setSelectedFramingId(id);
    } catch {
      showToast("Accès à la webcam refusé ou indisponible sur cet appareil.");
    }
  };

  const removeCamera = (id: string) => {
    const demoHandle = demoHandlesRef.current.get(id);
    if (demoHandle) {
      demoHandle.cleanup();
      demoHandlesRef.current.delete(id);
    } else {
      const target = cameras.find((c) => c.id === id);
      if (target?.kind === 'webcam') {
        target.stream.getTracks().forEach((t) => t.stop());
      }
    }

    setCameras((prev) => {
      const filtered = prev.filter((c) => c.id !== id);
      if (activeCamIdRef.current === id) {
        const fallback = filtered[0]?.id || null;
        activeCamIdRef.current = fallback;
        setProgramId(fallback);
        socketRef.current?.emit('host:switch-pgm', { roomCode, cameraId: fallback });
      }
      if (selectedFramingId === id) {
        setSelectedFramingId(filtered[0]?.id || null);
      }
      return filtered;
    });
  };

  // Socket.IO Host Room + WebRTC Signaling Receiver
  useEffect(() => {
    const socket = io();
    socketRef.current = socket;

    socket.on('connect', () => {
      socket.emit('host:join', { roomCode, userId: user.id });
    });

    socket.on('room:cameras-updated', (payload: { cameras: RemoteCameraInfo[] }) => {
      setConnectedPhones(payload.cameras);
      const activeSocketIds = new Set(payload.cameras.map((c) => c.socketId));

      // Cleanup disconnected mobile cameras
      setCameras((prev) =>
        prev.filter((c) => c.kind !== 'mobile' || (c.socketId && activeSocketIds.has(c.socketId))),
      );
      for (const [sid, pc] of peersRef.current.entries()) {
        if (!activeSocketIds.has(sid)) {
          pc.close();
          peersRef.current.delete(sid);
        }
      }
    });

    socket.on(
      'webrtc:offer',
      async (payload: { fromSocketId: string; sdp: RTCSessionDescriptionInit; cameraName?: string }) => {
        const existingPc = peersRef.current.get(payload.fromSocketId);
        if (existingPc) existingPc.close();

        const pc = new RTCPeerConnection(RTC_CONFIG);
        peersRef.current.set(payload.fromSocketId, pc);

        const inboundStream = new MediaStream();

        pc.ontrack = (event) => {
          inboundStream.addTrack(event.track);
          const camId = `mob_${payload.fromSocketId}`;
          setCameras((prev) => {
            const exists = prev.some((c) => c.id === camId);
            if (exists) {
              return prev.map((c) => (c.id === camId ? { ...c, stream: inboundStream } : c));
            }
            const nextCam: CameraSource = {
              id: camId,
              name: payload.cameraName || 'Caméra Mobile',
              kind: 'mobile',
              socketId: payload.fromSocketId,
              stream: inboundStream,
              connectedAt: new Date().toISOString(),
              framingGuide: true,
              isMuted: false,
              isSolo: false,
              volume: 100,
            };
            if (!activeCamIdRef.current) {
              activeCamIdRef.current = camId;
              setProgramId(camId);
              socket.emit('host:switch-pgm', { roomCode, cameraId: camId });
            }
            setSelectedFramingId(camId);
            return [...prev, nextCam];
          });
        };

        pc.onicecandidate = (e) => {
          if (e.candidate) {
            socket.emit('webrtc:ice-candidate', {
              targetSocketId: payload.fromSocketId,
              candidate: e.candidate.toJSON(),
            });
          }
        };

        await pc.setRemoteDescription(new RTCSessionDescription(payload.sdp));
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        socket.emit('webrtc:answer', {
          targetSocketId: payload.fromSocketId,
          sdp: pc.localDescription,
        });
      },
    );

    socket.on(
      'webrtc:ice-candidate',
      async (payload: { fromSocketId: string; candidate: RTCIceCandidateInit }) => {
        const pc = peersRef.current.get(payload.fromSocketId);
        if (pc && payload.candidate) {
          try {
            await pc.addIceCandidate(new RTCIceCandidate(payload.candidate));
          } catch {
            // ignore
          }
        }
      },
    );

    return () => {
      peersRef.current.forEach((pc) => pc.close());
      peersRef.current.clear();
      socket.disconnect();
    };
  }, [roomCode, user.id]);

  // Keyboard shortcuts 1, 2, 3, 4 for instant switching
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
      ) {
        return;
      }
      if (activeTab !== 'regie') return;
      const idx = ['1', '2', '3', '4'].indexOf(e.key);
      if (idx !== -1 && cameras[idx]) {
        switchProgramCamera(cameras[idx].id);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeTab, cameras, switchProgramCamera]);

  // PGM 30fps Canvas Compositor (supports Cut & 0.5s Fade)
  useEffect(() => {
    let rafId = 0;
    const renderPgm = (now: number) => {
      const canvas = pgmCanvasRef.current;
      if (canvas) {
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.fillStyle = '#07090D';
          ctx.fillRect(0, 0, canvas.width, canvas.height);

          const activeId = activeCamIdRef.current;
          const prevId = prevCamIdRef.current;
          const activeVid = activeId ? videoElementsRef.current.get(activeId) : undefined;
          const prevVid = prevId ? videoElementsRef.current.get(prevId) : undefined;

          const elapsed = now - transitionStartRef.current;
          const isFading =
            transitionModeRef.current === 'fade' &&
            prevVid &&
            activeVid &&
            prevId !== activeId &&
            elapsed < 500;

          const drawVideoCover = (vid: HTMLVideoElement, alpha: number) => {
            if (vid.readyState < 2 || !vid.videoWidth || !vid.videoHeight) return;
            ctx.save();
            ctx.globalAlpha = alpha;
            const srcAspect = vid.videoWidth / vid.videoHeight;
            const dstAspect = canvas.width / canvas.height;
            let sx = 0;
            let sy = 0;
            let sw = vid.videoWidth;
            let sh = vid.videoHeight;
            if (srcAspect > dstAspect) {
              sw = vid.videoHeight * dstAspect;
              sx = (vid.videoWidth - sw) / 2;
            } else {
              sh = vid.videoWidth / dstAspect;
              sy = (vid.videoHeight - sh) / 2;
            }
            ctx.drawImage(vid, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
            ctx.restore();
          };

          if (isFading && prevVid && activeVid) {
            const progress = Math.min(1, elapsed / 500);
            drawVideoCover(prevVid, 1 - progress);
            drawVideoCover(activeVid, progress);
          } else if (activeVid) {
            drawVideoCover(activeVid, 1);
          } else {
            ctx.fillStyle = '#475569';
            ctx.font = '500 24px "Plus Jakarta Sans", sans-serif';
            ctx.textAlign = 'center';
            ctx.fillText(
              'Ajoutez une caméra démo ou connectez un smartphone',
              canvas.width / 2,
              canvas.height / 2,
            );
            ctx.textAlign = 'left';
          }
        }
      }
      rafId = requestAnimationFrame(renderPgm);
    };

    rafId = requestAnimationFrame(renderPgm);
    return () => cancelAnimationFrame(rafId);
  }, []);

  // Recording Timer & Master VU Meter Loop
  useEffect(() => {
    let timerId = 0;
    if (isRecording) {
      timerId = window.setInterval(() => {
        setRecordSeconds(Math.floor((Date.now() - recordStartTimeRef.current) / 1000));
      }, 250);
    }
    return () => {
      if (timerId) window.clearInterval(timerId);
    };
  }, [isRecording]);

  useEffect(() => {
    const buf = new Uint8Array(128);
    const id = window.setInterval(() => {
      const analyser = masterAnalyserRef.current;
      if (!analyser) return;
      analyser.getByteTimeDomainData(buf);
      let sum = 0;
      for (let i = 0; i < buf.length; i++) {
        const n = (buf[i] - 128) / 128;
        sum += n * n;
      }
      setMasterLevel(Math.min(100, Math.round(Math.sqrt(sum / buf.length) * 320)));
    }, 80);
    return () => window.clearInterval(id);
  }, []);

  const handleMasterStreamReady = useCallback((stream: MediaStream, analyser: AnalyserNode) => {
    masterAudioStreamRef.current = stream;
    masterAnalyserRef.current = analyser;
  }, []);

  const consumeExportQuota = async (): Promise<boolean> => {
    try {
      const res = await fetch('/api/exports/consume', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (!res.ok || !data.allowed) {
        setAccountLimitReason(
          data.error ||
            "Limite de l'essai gratuit atteinte. Passez à StudioLive Pro (20 €/mois).",
        );
        setShowAccountModal(true);
        return false;
      }
      onUserUpdated(data.user as UserAccount);
      return true;
    } catch {
      return true;
    }
  };

  const toggleRecording = async () => {
    if (isRecording) {
      mediaRecorderRef.current?.stop();
      setIsRecording(false);
      socketRef.current?.emit('host:recording-state', { roomCode, isRecording: false });
      return;
    }

    // Check trial status before starting new recording
    if (user.plan !== 'active') {
      const expired = Date.now() > new Date(user.trialEndsAt).getTime();
      if (expired || user.exportsUsed >= user.maxTrialExports) {
        setAccountLimitReason(
          expired
            ? 'Votre essai gratuit de 30 jours est expiré. Souscrivez à 20 €/mois pour démarrer un nouveau direct.'
            : 'Vous avez atteint les 3 exports complets de l’essai gratuit. Passez à StudioLive Pro (20 €/mois).',
        );
        setShowAccountModal(true);
        return;
      }
    }

    const canvas = pgmCanvasRef.current;
    if (!canvas) return;

    const canvasStream = canvas.captureStream(30);
    const combinedTracks = [...canvasStream.getVideoTracks()];
    if (masterAudioStreamRef.current) {
      combinedTracks.push(...masterAudioStreamRef.current.getAudioTracks());
    }
    const mixedStream = new MediaStream(combinedTracks);

    const mimeType = MediaRecorder.isTypeSupported('video/webm;codecs=vp9,opus')
      ? 'video/webm;codecs=vp9,opus'
      : 'video/webm';

    const recorder = new MediaRecorder(mixedStream, { mimeType });
    recordedChunksRef.current = [];

    recorder.ondataavailable = (e) => {
      if (e.data.size > 0) recordedChunksRef.current.push(e.data);
    };

    recorder.onstop = async () => {
      const blob = new Blob(recordedChunksRef.current, { type: 'video/webm' });
      const durationSec = Math.max(1, Math.round((Date.now() - recordStartTimeRef.current) / 1000));
      const nowLabel = new Date().toLocaleTimeString('fr-FR', {
        hour: '2-digit',
        minute: '2-digit',
      });
      const filename = `StudioLive_Direct_${nowLabel.replace(':', 'h')}.webm`;

      if (lastRecordedDownload?.url) {
        URL.revokeObjectURL(lastRecordedDownload.url);
      }
      const dlUrl = URL.createObjectURL(blob);
      setLastRecordedDownload({ url: dlUrl, filename });

      // Consume 1 export slot & save into Media Library (IndexedDB + Server)
      await consumeExportQuota();
      const projectId = `rec_${Date.now()}`;
      await saveVideoBlob(projectId, blob);

      const newProject: MediaProject = {
        id: projectId,
        userId: user.id,
        title: `Direct Studio ${nowLabel}`,
        durationSec,
        createdAt: new Date().toISOString(),
        format: '16:9',
        trimStart: 0,
        trimEnd: durationSec,
        lowerThirdText: '',
        speed: 1,
        sourceType: 'recording',
      };

      const res = await fetch('/api/projects', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(newProject),
      });
      if (res.ok) {
        const data = await res.json();
        onProjectsUpdated([data.project as MediaProject, ...projects]);
      } else {
        onProjectsUpdated([newProject, ...projects]);
      }

      showToast('Direct enregistré et ajouté à la bibliothèque de montage.');
    };

    recordStartTimeRef.current = Date.now();
    setRecordSeconds(0);
    mediaRecorderRef.current = recorder;
    recorder.start(300);
    setIsRecording(true);
    socketRef.current?.emit('host:recording-state', { roomCode, isRecording: true });
  };

  // Framing Assistant actions
  const selectedFramingCam =
    cameras.find((c) => c.id === selectedFramingId) || cameras[0] || null;

  const sendFramingCommand = (opt: FramingCommandOption) => {
    if (!selectedFramingCam) return;
    if (selectedFramingCam.kind === 'mobile' && selectedFramingCam.socketId) {
      socketRef.current?.emit('host:framing-command', {
        roomCode,
        targetSocketId: selectedFramingCam.socketId,
        command: opt.id,
        label: opt.label,
      });
      showToast(`Consigne envoyée à ${selectedFramingCam.name} : « ${opt.label} »`);
    } else {
      showToast(`Aperçu consigne (${selectedFramingCam.name}) : « ${opt.label} »`);
    }
  };

  const toggleFramingGuide = () => {
    if (!selectedFramingCam) return;
    const nextVal = !selectedFramingCam.framingGuide;
    setCameras((prev) =>
      prev.map((c) => (c.id === selectedFramingCam.id ? { ...c, framingGuide: nextVal } : c)),
    );
    if (selectedFramingCam.kind === 'mobile' && selectedFramingCam.socketId) {
      socketRef.current?.emit('host:toggle-guide', {
        roomCode,
        targetSocketId: selectedFramingCam.socketId,
        enabled: nextVal,
      });
    }
  };

  const memorizeFramingSnapshot = async () => {
    if (!selectedFramingCam) return;
    const vid = videoElementsRef.current.get(selectedFramingCam.id);
    if (!vid || vid.readyState < 2) {
      showToast('Flux vidéo en cours de chargement...');
      return;
    }
    const snapCanvas = document.createElement('canvas');
    snapCanvas.width = 640;
    snapCanvas.height = 360;
    const ctx = snapCanvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(vid, 0, 0, snapCanvas.width, snapCanvas.height);
    const ghostDataUrl = snapCanvas.toDataURL('image/jpeg', 0.65);

    // Save to DB + broadcast to smartphone
    const res = await fetch('/api/cameras/preset', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        cameraName: selectedFramingCam.name,
        ghostDataUrl,
      }),
    });
    if (res.ok) {
      const data = await res.json();
      onPresetsUpdated(data.presets as CameraPreset[]);
    }

    if (selectedFramingCam.kind === 'mobile' && selectedFramingCam.socketId) {
      socketRef.current?.emit('host:save-ghost', {
        roomCode,
        targetSocketId: selectedFramingCam.socketId,
        cameraName: selectedFramingCam.name,
        ghostDataUrl,
      });
    }

    setCameras((prev) =>
      prev.map((c) => (c.id === selectedFramingCam.id ? { ...c, ghostDataUrl } : c)),
    );
    showToast(`Cadrage mémorisé pour « ${selectedFramingCam.name} »`);
  };

  const formatTimecode = (sec: number) => {
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = sec % 60;
    return [h, m, s].map((v) => String(v).padStart(2, '0')).join(':');
  };

  return (
    <div className="min-h-screen bg-[#0B0D12] text-slate-100 flex flex-col">
      {/* Studio Top Bar */}
      <header className="sticky top-0 z-30 border-b border-slate-800 bg-[#0F1219]/95 backdrop-blur-md">
        <div className="mx-auto flex max-w-[1600px] items-center justify-between gap-6 px-4 sm:px-6 py-3">
          <div className="flex items-center gap-6">
            <span className="font-display text-lg font-bold tracking-tight text-white whitespace-nowrap shrink-0">
              StudioLive
            </span>

            <nav className="flex items-center gap-1 rounded-lg bg-[#0B0D12] p-1 border border-slate-800">
              <button
                type="button"
                onClick={() => setActiveTab('regie')}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  activeTab === 'regie'
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <Video className="w-3.5 h-3.5" />
                Régie Live
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('montage')}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  activeTab === 'montage'
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <Film className="w-3.5 h-3.5" />
                Montage & Médias
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('diffusion')}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  activeTab === 'diffusion'
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <Radio className="w-3.5 h-3.5" />
                Diffusion Live
              </button>
            </nav>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => {
                setAccountLimitReason(null);
                setShowAccountModal(true);
              }}
              className="hidden sm:inline-flex items-center rounded-md border border-slate-700 bg-[#0B0D12] px-3 py-1.5 text-xs font-medium text-slate-300 hover:border-slate-600 hover:text-white transition-colors whitespace-nowrap cursor-pointer"
            >
              {user.plan === 'active'
                ? 'StudioLive Pro · Actif'
                : `Essai gratuit : ${daysLeft} jour${daysLeft > 1 ? 's' : ''} restant${daysLeft > 1 ? 's' : ''}`}
            </button>

            <button
              type="button"
              onClick={() => {
                setAccountLimitReason(null);
                setShowAccountModal(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-800 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-700 transition-colors whitespace-nowrap cursor-pointer"
            >
              <User className="w-3.5 h-3.5" />
              Mon compte
            </button>
          </div>
        </div>
      </header>

      {toastMessage && (
        <div className="fixed bottom-5 right-5 z-50 rounded-lg border border-blue-500/40 bg-[#13161E] px-4 py-3 text-xs font-medium text-white shadow-2xl">
          {toastMessage}
        </div>
      )}

      <main className="mx-auto w-full max-w-[1600px] flex-1 p-4 sm:p-6">
        {activeTab === 'regie' && (
          <div className="space-y-5">
            {/* Top Workspace Row: Central PGM Monitor + Framing Assistant */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
              {/* Program Monitor (PGM) */}
              <div className="lg:col-span-8 rounded-xl border border-slate-800 bg-[#13161E] p-4 flex flex-col justify-between gap-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <span
                      className={`rounded px-2.5 py-1 text-xs font-bold tracking-wide text-white ${
                        isRecording ? 'bg-red-600' : 'bg-slate-800'
                      }`}
                    >
                      PROGRAMME (PGM)
                    </span>
                    <span className="text-xs text-slate-400">
                      {cameras.find((c) => c.id === programId)?.name || 'Aucune source active'}
                    </span>
                  </div>

                  {/* Transition Selector */}
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-slate-400">Transition :</span>
                    <div className="flex items-center gap-1 rounded-lg bg-[#0B0D12] p-1 border border-slate-800">
                      <button
                        type="button"
                        onClick={() => setTransitionMode('cut')}
                        className={`rounded px-2.5 py-1 text-xs font-semibold transition-colors cursor-pointer ${
                          transitionMode === 'cut'
                            ? 'bg-blue-600 text-white'
                            : 'text-slate-400 hover:text-white'
                        }`}
                      >
                        Coupe franche
                      </button>
                      <button
                        type="button"
                        onClick={() => setTransitionMode('fade')}
                        className={`rounded px-2.5 py-1 text-xs font-semibold transition-colors cursor-pointer ${
                          transitionMode === 'fade'
                            ? 'bg-blue-600 text-white'
                            : 'text-slate-400 hover:text-white'
                        }`}
                      >
                        Fondu 0,5s
                      </button>
                    </div>
                  </div>
                </div>

                {/* Live PGM Canvas with Red Recording Frame */}
                <div
                  className={`relative aspect-video w-full overflow-hidden rounded-lg bg-black transition-all ${
                    isRecording ? 'ring-4 ring-red-600' : 'border border-slate-800'
                  }`}
                >
                  <canvas
                    ref={pgmCanvasRef}
                    width={1280}
                    height={720}
                    className="h-full w-full object-contain"
                  />
                  {isRecording && (
                    <div className="absolute top-3 left-3 rounded bg-red-600 px-2.5 py-1 text-xs font-bold text-white font-mono-tabular">
                      ENREGISTREMENT · {formatTimecode(recordSeconds)}
                    </div>
                  )}
                </div>

                {/* Direct Controls Bar: Record, Timecode, Master Audio Level, Download */}
                <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-slate-800 bg-[#0B0D12] px-4 py-3">
                  <div className="flex items-center gap-4">
                    <button
                      type="button"
                      onClick={toggleRecording}
                      className={`inline-flex items-center gap-2 rounded-lg px-4 py-2.5 text-xs font-semibold text-white transition-colors cursor-pointer whitespace-nowrap ${
                        isRecording
                          ? 'bg-slate-700 hover:bg-slate-600'
                          : 'bg-red-600 hover:bg-red-500'
                      }`}
                    >
                      {isRecording ? (
                        <>
                          <Square className="w-3.5 h-3.5 fill-current" />
                          Arrêter l&apos;enregistrement
                        </>
                      ) : (
                        <>
                          <span className="h-2.5 w-2.5 rounded-full bg-white" />
                          Démarrer l&apos;enregistrement
                        </>
                      )}
                    </button>

                    <div className="font-mono-tabular text-lg font-bold text-white">
                      {formatTimecode(recordSeconds)}
                    </div>
                  </div>

                  {/* Master Audio Meter + Instant Download */}
                  <div className="flex flex-wrap items-center gap-4">
                    <div className="flex items-center gap-2.5">
                      <span className="text-xs text-slate-400">Niveau maître</span>
                      <div className="h-2.5 w-28 overflow-hidden rounded-full bg-slate-900">
                        <div
                          className={`h-full transition-all duration-75 ${
                            masterLevel > 82
                              ? 'bg-red-500'
                              : masterLevel > 58
                                ? 'bg-amber-400'
                                : 'bg-emerald-500'
                          }`}
                          style={{ width: `${masterLevel}%` }}
                        />
                      </div>
                    </div>

                    {lastRecordedDownload && !isRecording && (
                      <a
                        href={lastRecordedDownload.url}
                        download={lastRecordedDownload.filename}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-500 transition-colors whitespace-nowrap"
                      >
                        <Download className="w-3.5 h-3.5" />
                        Télécharger le direct (.webm)
                      </a>
                    )}
                  </div>
                </div>
              </div>

              {/* Right Panel: Assistant Cadrage */}
              <div className="lg:col-span-4 rounded-xl border border-slate-800 bg-[#13161E] p-4 flex flex-col justify-between gap-4">
                <div className="space-y-4">
                  <div className="flex items-center justify-between border-b border-slate-800 pb-3">
                    <div className="flex items-center gap-2">
                      <Sliders className="w-4 h-4 text-emerald-400" />
                      <h2 className="font-display text-sm font-bold text-white">
                        Assistant Cadrage
                      </h2>
                    </div>
                    <span className="text-xs text-slate-400">
                      {presets.length} repère{presets.length > 1 ? 's' : ''} mémorisé
                      {presets.length > 1 ? 's' : ''}
                    </span>
                  </div>

                  {cameras.length === 0 ? (
                    <p className="text-xs text-slate-400">
                      Connectez une caméra pour envoyer des consignes de cadrage.
                    </p>
                  ) : (
                    <>
                      <div>
                        <label className="block text-xs text-slate-400 mb-1.5">
                          Caméra ciblée
                        </label>
                        <select
                          value={selectedFramingCam?.id || ''}
                          onChange={(e) => setSelectedFramingId(e.target.value)}
                          className="w-full rounded-lg border border-slate-700 bg-[#0B0D12] px-3 py-2 text-xs font-medium text-white focus:border-blue-500 focus:outline-none"
                        >
                          {cameras.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.name} ({c.kind === 'mobile' ? 'Smartphone' : c.kind === 'webcam' ? 'Webcam' : 'Démo'})
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="space-y-2">
                        <p className="text-xs font-medium text-slate-300">
                          Consignes visuelles et sonores en direct
                        </p>
                        <div className="grid grid-cols-2 gap-2">
                          {FRAMING_COMMANDS.map((cmd) => (
                            <button
                              key={cmd.id}
                              type="button"
                              onClick={() => sendFramingCommand(cmd)}
                              className={`rounded-lg border px-3 py-2 text-xs font-medium transition-colors cursor-pointer text-left ${
                                cmd.id === 'perfect'
                                  ? 'col-span-2 border-emerald-500/40 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20 text-center font-semibold'
                                  : 'border-slate-700 bg-[#0B0D12] text-slate-200 hover:border-blue-500 hover:text-white'
                              }`}
                            >
                              {cmd.label}
                            </button>
                          ))}
                        </div>
                      </div>
                    </>
                  )}
                </div>

                {selectedFramingCam && (
                  <div className="space-y-2 border-t border-slate-800 pt-3">
                    <button
                      type="button"
                      onClick={toggleFramingGuide}
                      className={`w-full inline-flex items-center justify-center gap-2 rounded-lg border py-2 text-xs font-semibold transition-colors cursor-pointer ${
                        selectedFramingCam.framingGuide
                          ? 'border-blue-500/40 bg-blue-600/15 text-blue-300'
                          : 'border-slate-700 bg-[#0B0D12] text-slate-300'
                      }`}
                    >
                      <Grid className="w-3.5 h-3.5" />
                      {selectedFramingCam.framingGuide
                        ? 'Grille & repère visage activés'
                        : 'Afficher la grille de cadrage'}
                    </button>

                    <button
                      type="button"
                      onClick={memorizeFramingSnapshot}
                      className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-amber-500 py-2.5 text-xs font-bold text-slate-950 hover:bg-amber-400 transition-colors cursor-pointer"
                    >
                      <BookmarkCheck className="w-4 h-4" />
                      Mémoriser ce cadrage
                    </button>
                  </div>
                )}
              </div>
            </div>

            {/* Preview (PVW) Multi-cam Grid */}
            <section className="rounded-xl border border-slate-800 bg-[#13161E] p-4 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-3">
                <div>
                  <h2 className="font-display text-sm font-bold text-white">
                    Prévisualisation (PVW) · Commutation touches 1, 2, 3, 4
                  </h2>
                  <p className="text-xs text-slate-400">
                    Cliquez sur une caméra ou appuyez sur 1–4 pour la passer à l&apos;antenne
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setShowConnectModal(true)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-500 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <QrCode className="w-3.5 h-3.5" />
                    Connecter une caméra
                  </button>

                  <button
                    type="button"
                    onClick={addDemoCamera}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-[#0B0D12] px-3.5 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Ajouter une caméra démo
                  </button>

                  <button
                    type="button"
                    onClick={addLocalWebcam}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-[#0B0D12] px-3.5 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <Laptop className="w-3.5 h-3.5" />
                    Webcam PC
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                {cameras.map((cam, index) => {
                  const isLive = cam.id === programId;
                  return (
                    <div
                      key={cam.id}
                      onClick={() => switchProgramCamera(cam.id)}
                      className={`group relative overflow-hidden rounded-lg border-2 bg-[#0B0D12] transition-all cursor-pointer ${
                        isLive
                          ? 'border-red-600'
                          : 'border-slate-800 hover:border-emerald-500/70'
                      }`}
                    >
                      <div className="aspect-video w-full bg-black relative">
                        <VideoPreviewTile stream={cam.stream} />

                        {/* Shortcut Key & Tally Indicator */}
                        <div className="absolute top-2 left-2 flex items-center gap-1.5">
                          <span className="rounded bg-black/80 px-2 py-0.5 font-mono-tabular text-xs font-bold text-white">
                            {index + 1}
                          </span>
                          <span
                            className={`rounded px-2 py-0.5 text-[10px] font-bold text-white ${
                              isLive ? 'bg-red-600' : 'bg-emerald-600'
                            }`}
                          >
                            {isLive ? "À L'ANTENNE" : 'PVW'}
                          </span>
                        </div>

                        <button
                          type="button"
                          aria-label={`Retirer ${cam.name}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            removeCamera(cam.id);
                          }}
                          className="absolute top-2 right-2 rounded bg-black/70 p-1 text-slate-300 opacity-0 group-hover:opacity-100 hover:text-red-400 transition-opacity cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      <div className="flex items-center justify-between px-3 py-2 text-xs">
                        <span className="font-semibold text-white truncate">{cam.name}</span>
                        <span className="text-slate-400 flex items-center gap-1 shrink-0">
                          <Camera className="w-3 h-3" />
                          {cam.kind === 'mobile' ? 'Mobile' : cam.kind === 'webcam' ? 'PC' : 'Démo'}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>

            {/* Audio Mixer Console */}
            <AudioMixer
              cameras={cameras}
              onUpdateCameraAudio={(id, patch) => {
                setCameras((prev) => prev.map((c) => (c.id === id ? { ...c, ...patch } : c)));
              }}
              onMasterStreamReady={handleMasterStreamReady}
            />
          </div>
        )}

        {activeTab === 'montage' && (
          <MediaEditorView
            token={token}
            projects={projects}
            onProjectsChange={onProjectsUpdated}
            onConsumeExport={consumeExportQuota}
          />
        )}

        {activeTab === 'diffusion' && (
          <LiveStreamConfigView
            token={token}
            rtmp={rtmp}
            onRtmpUpdated={onRtmpUpdated}
          />
        )}
      </main>

      {showConnectModal && (
        <ConnectCameraModal
          roomCode={roomCode}
          connectedPhones={connectedPhones}
          onClose={() => setShowConnectModal(false)}
          onOpenMobileSimulator={() => {
            setShowConnectModal(false);
            setShowEmbeddedPhone(true);
            onOpenMobileSimulator(roomCode);
          }}
        />
      )}

      {showEmbeddedPhone && (
        <div className="fixed bottom-4 right-4 z-40 w-[340px] h-[600px] rounded-2xl border border-slate-700 bg-[#0B0D12] shadow-2xl flex flex-col overflow-hidden">
          <div className="flex items-center justify-between border-b border-slate-800 bg-[#13161E] px-3.5 py-2.5 text-xs">
            <div className="flex items-center gap-2 font-semibold text-white">
              <Smartphone className="w-3.5 h-3.5 text-blue-400" />
              <span>Simulateur Smartphone ({roomCode})</span>
            </div>
            <button
              type="button"
              onClick={() => setShowEmbeddedPhone(false)}
              aria-label="Fermer le simulateur"
              className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-white cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="flex-1 min-h-0">
            <MobileCameraView
              roomCode={roomCode}
              embedded
              onExit={() => setShowEmbeddedPhone(false)}
            />
          </div>
        </div>
      )}

      {showAccountModal && (
        <AccountModal
          token={token}
          user={user}
          invoices={invoices}
          limitReason={accountLimitReason}
          onClose={() => setShowAccountModal(false)}
          onUpdated={onUserUpdated}
          onLogout={onLogout}
        />
      )}
    </div>
  );
}
