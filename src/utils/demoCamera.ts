export interface DemoCameraPreset {
  name: string;
  subtitle: string;
  accent: string;
  bgTop: string;
  bgBottom: string;
  silhouetteScale: number;
  cameraAngleLabel: string;
  voiceFreq: number;
}

export const DEMO_PRESETS: DemoCameraPreset[] = [
  {
    name: 'Plan Large Studio',
    subtitle: 'Caméra Principale · 1080p',
    accent: '#3B82F6',
    bgTop: '#111827',
    bgBottom: '#0B0F19',
    silhouetteScale: 0.78,
    cameraAngleLabel: 'CAM 01 · PLAN LARGE',
    voiceFreq: 165,
  },
  {
    name: 'Caméra Invité',
    subtitle: 'Angle Latéral · 1080p',
    accent: '#F59E0B',
    bgTop: '#1A1412',
    bgBottom: '#0E0B0A',
    silhouetteScale: 0.96,
    cameraAngleLabel: 'CAM 02 · INVITÉ',
    voiceFreq: 210,
  },
  {
    name: 'Plan Serré',
    subtitle: 'Détail Présentateur · 1080p',
    accent: '#10B981',
    bgTop: '#0F1B18',
    bgBottom: '#09110F',
    silhouetteScale: 1.24,
    cameraAngleLabel: 'CAM 03 · PLAN SERRÉ',
    voiceFreq: 185,
  },
];

export interface DemoStreamHandle {
  stream: MediaStream;
  cleanup: () => void;
}

export function createDemoCameraStream(index: number, sharedAudioCtx?: AudioContext): DemoStreamHandle {
  const preset = DEMO_PRESETS[index % DEMO_PRESETS.length];
  const canvas = document.createElement('canvas');
  canvas.width = 1280;
  canvas.height = 720;
  const ctx = canvas.getContext('2d')!;

  let rafId = 0;
  let running = true;
  const startTime = performance.now();

  const renderFrame = (now: number) => {
    if (!running) return;
    const t = (now - startTime) / 1000;

    // Studio background gradient
    const grad = ctx.createLinearGradient(0, 0, 0, canvas.height);
    grad.addColorStop(0, preset.bgTop);
    grad.addColorStop(1, preset.bgBottom);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // Subtle acoustic wall slats
    ctx.fillStyle = 'rgba(255, 255, 255, 0.025)';
    for (let x = 60; x < canvas.width - 60; x += 48) {
      ctx.fillRect(x, 60, 14, canvas.height - 160);
    }

    // Soft studio key light glow
    const glowX = canvas.width * 0.5 + Math.sin(t * 0.4 + index) * 40;
    const glow = ctx.createRadialGradient(glowX, 240, 20, glowX, 300, 420);
    glow.addColorStop(0, `${preset.accent}28`);
    glow.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // Animated presenter/guest silhouette & subtle breathing motion
    const centerX = canvas.width / 2 + Math.sin(t * 0.7 + index * 1.5) * 14;
    const bobY = Math.sin(t * 1.4 + index) * 6;
    const scale = preset.silhouetteScale;

    ctx.save();
    ctx.translate(centerX, 460 + bobY);
    ctx.scale(scale, scale);

    // Shoulders
    ctx.fillStyle = '#1E2534';
    ctx.beginPath();
    ctx.ellipse(0, 120, 180, 125, 0, Math.PI, 0, false);
    ctx.lineTo(180, 240);
    ctx.lineTo(-180, 240);
    ctx.closePath();
    ctx.fill();

    // Rim light on shoulders
    ctx.strokeStyle = `${preset.accent}80`;
    ctx.lineWidth = 3;
    ctx.stroke();

    // Head
    ctx.fillStyle = '#252E40';
    ctx.beginPath();
    ctx.arc(0, -60, 68, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = `${preset.accent}AA`;
    ctx.lineWidth = 2.5;
    ctx.stroke();

    // Studio condenser mic arm
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.moveTo(-210, 170);
    ctx.lineTo(-75, 55);
    ctx.stroke();
    ctx.fillStyle = '#0F172A';
    ctx.beginPath();
    ctx.roundRect(-86, 26, 24, 44, 10);
    ctx.fill();
    ctx.restore();

    // Studio Desk foreground
    ctx.fillStyle = '#0F131C';
    ctx.fillRect(0, 610, canvas.width, 110);
    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    ctx.fillRect(0, 610, canvas.width, 2);

    // Subtle simulated audio speech pulse bars
    const speechActive = Math.sin(t * 2.2 + index * 2.1) > -0.15;
    const barCount = 16;
    for (let i = 0; i < barCount; i++) {
      const amp = speechActive
        ? 10 + Math.abs(Math.sin(t * 9 + i * 0.65 + index)) * 34
        : 4;
      ctx.fillStyle = preset.accent;
      ctx.fillRect(48 + i * 10, 668 - amp, 6, amp);
    }

    // Minimalist viewfinder corner reticles
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.25)';
    ctx.lineWidth = 2;
    const pad = 32;
    const len = 28;
    // Top-left
    ctx.beginPath();
    ctx.moveTo(pad, pad + len);
    ctx.lineTo(pad, pad);
    ctx.lineTo(pad + len, pad);
    // Top-right
    ctx.moveTo(canvas.width - pad - len, pad);
    ctx.lineTo(canvas.width - pad, pad);
    ctx.lineTo(canvas.width - pad, pad + len);
    // Bottom-left
    ctx.moveTo(pad, canvas.height - pad - len);
    ctx.lineTo(pad, canvas.height - pad);
    ctx.lineTo(pad + len, canvas.height - pad);
    // Bottom-right
    ctx.moveTo(canvas.width - pad - len, canvas.height - pad);
    ctx.lineTo(canvas.width - pad, canvas.height - pad);
    ctx.lineTo(canvas.width - pad, canvas.height - pad - len);
    ctx.stroke();

    // Camera overlay info
    ctx.fillStyle = 'rgba(241, 245, 249, 0.85)';
    ctx.font = '600 20px "JetBrains Mono", monospace';
    ctx.fillText(preset.cameraAngleLabel, 48, 64);

    const timeStr = new Date().toLocaleTimeString('fr-FR');
    ctx.fillStyle = 'rgba(148, 163, 184, 0.8)';
    ctx.font = '500 18px "JetBrains Mono", monospace';
    ctx.fillText(`SIMULATION STUDIO · ${timeStr}`, 48, 92);

    rafId = requestAnimationFrame(renderFrame);
  };

  rafId = requestAnimationFrame(renderFrame);
  const videoStream = canvas.captureStream(30);

  // Add subtle synthesized voice-like audio track so VU meters and auto-ducking respond realistically
  let ownCtx = false;
  let audioCtx = sharedAudioCtx;
  if (!audioCtx) {
    audioCtx = new AudioContext();
    ownCtx = true;
  }

  const dest = audioCtx.createMediaStreamDestination();
  const osc = audioCtx.createOscillator();
  const gain = audioCtx.createGain();
  const filter = audioCtx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = 600;

  osc.type = 'triangle';
  osc.frequency.value = preset.voiceFreq;
  gain.gain.value = 0.008; // very quiet warm tone so it drives meters cleanly without being intrusive

  // Modulate gain to mimic speaking cadence
  const cadenceTimer = window.setInterval(() => {
    if (!audioCtx || audioCtx.state === 'closed') return;
    const t = performance.now() / 1000;
    const active = Math.sin(t * 2.2 + index * 2.1) > -0.15;
    const target = active ? 0.015 + Math.random() * 0.02 : 0.0005;
    gain.gain.setTargetAtTime(target, audioCtx.currentTime, 0.08);
  }, 180);

  osc.connect(filter);
  filter.connect(gain);
  gain.connect(dest);
  osc.start();

  const combined = new MediaStream([
    ...videoStream.getVideoTracks(),
    ...dest.stream.getAudioTracks(),
  ]);

  return {
    stream: combined,
    cleanup: () => {
      running = false;
      cancelAnimationFrame(rafId);
      window.clearInterval(cadenceTimer);
      try {
        osc.stop();
        osc.disconnect();
        if (ownCtx && audioCtx && audioCtx.state !== 'closed') {
          void audioCtx.close();
        }
      } catch {
        // ignore cleanup errors
      }
      combined.getTracks().forEach((tr) => tr.stop());
    },
  };
}

export function createAmbientMusicGenerator(audioCtx: AudioContext) {
  const output = audioCtx.createGain();
  output.gain.value = 0.35;

  const filter = audioCtx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = 720;
  filter.connect(output);

  // Warm ambient chord pad (Cmaj9 gentle pad)
  const freqs = [130.81, 196.0, 246.94, 293.66];
  const oscs: OscillatorNode[] = [];
  freqs.forEach((f, idx) => {
    const osc = audioCtx.createOscillator();
    osc.type = idx % 2 === 0 ? 'sine' : 'triangle';
    osc.frequency.value = f;
    const oscGain = audioCtx.createGain();
    oscGain.gain.value = 0.035;
    osc.connect(oscGain);
    oscGain.connect(filter);
    osc.start();
    oscs.push(osc);
  });

  // Gentle filter sweep
  const sweepTimer = window.setInterval(() => {
    if (audioCtx.state === 'closed') return;
    const t = performance.now() / 1000;
    filter.frequency.setTargetAtTime(520 + Math.sin(t * 0.5) * 220, audioCtx.currentTime, 0.25);
  }, 250);

  return {
    node: output,
    stop: () => {
      window.clearInterval(sweepTimer);
      oscs.forEach((o) => {
        try {
          o.stop();
          o.disconnect();
        } catch {
          // ignore
        }
      });
    },
  };
}
