import { useEffect, useRef, useState } from 'react';
import { Headphones, Music, Upload, Volume2, VolumeX, Wand2 } from 'lucide-react';
import type { CameraSource } from '../types';
import { createAmbientMusicGenerator } from '../utils/demoCamera';

interface AudioMixerProps {
  cameras: CameraSource[];
  onUpdateCameraAudio: (id: string, patch: Partial<Pick<CameraSource, 'volume' | 'isMuted' | 'isSolo'>>) => void;
  onMasterStreamReady: (stream: MediaStream, masterAnalyser: AnalyserNode) => void;
}

interface ChannelNode {
  source: MediaStreamAudioSourceNode;
  gain: GainNode;
  analyser: AnalyserNode;
  streamId: string;
}

export default function AudioMixer({
  cameras,
  onUpdateCameraAudio,
  onMasterStreamReady,
}: AudioMixerProps) {
  const audioCtxRef = useRef<AudioContext | null>(null);
  const masterDestRef = useRef<MediaStreamAudioDestinationNode | null>(null);
  const masterAnalyserRef = useRef<AnalyserNode | null>(null);
  const channelNodesRef = useRef<Map<string, ChannelNode>>(new Map());

  // Music channel state
  const [musicVolume, setMusicVolume] = useState(65);
  const [musicMuted, setMusicMuted] = useState(false);
  const [musicSolo, setMusicSolo] = useState(false);
  const [musicPlaying, setMusicPlaying] = useState(false);
  const [musicTitle, setMusicTitle] = useState('Ambiance Studio intégrée');
  const [autoDucking, setAutoDucking] = useState(true);
  const [isDuckingActive, setIsDuckingActive] = useState(false);
  const [levels, setLevels] = useState<Record<string, number>>({});

  const musicGainRef = useRef<GainNode | null>(null);
  const musicAnalyserRef = useRef<AnalyserNode | null>(null);
  const musicSynthRef = useRef<{ node: GainNode; stop: () => void } | null>(null);
  const audioFileElRef = useRef<HTMLAudioElement | null>(null);
  const audioFileSourceRef = useRef<MediaElementAudioSourceNode | null>(null);
  const camerasRef = useRef(cameras);
  camerasRef.current = cameras;

  const musicStateRef = useRef({ musicVolume, musicMuted, musicSolo, musicPlaying, autoDucking });
  musicStateRef.current = { musicVolume, musicMuted, musicSolo, musicPlaying, autoDucking };

  // Initialize Web Audio Context + Master bus once
  useEffect(() => {
    const ctx = new AudioContext();
    const masterDest = ctx.createMediaStreamDestination();
    const masterAnalyser = ctx.createAnalyser();
    masterAnalyser.fftSize = 256;

    const musicGain = ctx.createGain();
    const musicAnalyser = ctx.createAnalyser();
    musicAnalyser.fftSize = 256;
    musicGain.gain.value = 0;

    musicGain.connect(musicAnalyser);
    musicAnalyser.connect(masterDest);
    musicAnalyser.connect(masterAnalyser);

    audioCtxRef.current = ctx;
    masterDestRef.current = masterDest;
    masterAnalyserRef.current = masterAnalyser;
    musicGainRef.current = musicGain;
    musicAnalyserRef.current = musicAnalyser;

    onMasterStreamReady(masterDest.stream, masterAnalyser);

    return () => {
      musicSynthRef.current?.stop();
      channelNodesRef.current.forEach((ch) => {
        try {
          ch.source.disconnect();
          ch.gain.disconnect();
          ch.analyser.disconnect();
        } catch {
          // ignore
        }
      });
      channelNodesRef.current.clear();
      if (ctx.state !== 'closed') {
        void ctx.close();
      }
    };
  }, [onMasterStreamReady]);

  // Sync camera audio tracks into Web Audio channels
  useEffect(() => {
    const ctx = audioCtxRef.current;
    const masterDest = masterDestRef.current;
    const masterAnalyser = masterAnalyserRef.current;
    if (!ctx || !masterDest || !masterAnalyser) return;

    const currentIds = new Set(cameras.map((c) => c.id));

    // Remove disconnected cameras
    for (const [id, node] of channelNodesRef.current.entries()) {
      if (!currentIds.has(id)) {
        try {
          node.source.disconnect();
          node.gain.disconnect();
          node.analyser.disconnect();
        } catch {
          // ignore
        }
        channelNodesRef.current.delete(id);
      }
    }

    // Add or update active cameras
    for (const cam of cameras) {
      const hasAudio = cam.stream.getAudioTracks().length > 0;
      const existing = channelNodesRef.current.get(cam.id);

      if (hasAudio && (!existing || existing.streamId !== cam.stream.id)) {
        if (existing) {
          try {
            existing.source.disconnect();
            existing.gain.disconnect();
            existing.analyser.disconnect();
          } catch {
            // ignore
          }
        }
        try {
          const source = ctx.createMediaStreamSource(cam.stream);
          const gain = ctx.createGain();
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 256;

          source.connect(gain);
          gain.connect(analyser);
          analyser.connect(masterDest);
          analyser.connect(masterAnalyser);

          channelNodesRef.current.set(cam.id, {
            source,
            gain,
            analyser,
            streamId: cam.stream.id,
          });
        } catch {
          // ignore if stream has no playable audio track
        }
      }
    }
  }, [cameras]);

  // Real-time gain, solo/mute, VU metering & Auto-Ducking loop
  useEffect(() => {
    let rafId = 0;
    const buf = new Uint8Array(128);
    let lastUiUpdate = 0;

    const getRms = (analyser: AnalyserNode): number => {
      analyser.getByteTimeDomainData(buf);
      let sum = 0;
      for (let i = 0; i < buf.length; i++) {
        const norm = (buf[i] - 128) / 128;
        sum += norm * norm;
      }
      const rms = Math.sqrt(sum / buf.length);
      return Math.min(100, Math.round(rms * 320));
    };

    const tick = (now: number) => {
      const ctx = audioCtxRef.current;
      if (ctx) {
        const cams = camerasRef.current;
        const mState = musicStateRef.current;
        const anySolo = cams.some((c) => c.isSolo) || mState.musicSolo;

        let maxVoiceLevel = 0;
        const nextLevels: Record<string, number> = {};

        for (const cam of cams) {
          const ch = channelNodesRef.current.get(cam.id);
          if (!ch) {
            nextLevels[cam.id] = 0;
            continue;
          }
          const audible = !cam.isMuted && (!anySolo || cam.isSolo);
          const targetGain = audible ? cam.volume / 100 : 0;
          ch.gain.gain.setTargetAtTime(targetGain, ctx.currentTime, 0.04);

          const lvl = audible ? getRms(ch.analyser) : 0;
          nextLevels[cam.id] = lvl;
          if (lvl > maxVoiceLevel) maxVoiceLevel = lvl;
        }

        const musicAudible =
          mState.musicPlaying && !mState.musicMuted && (!anySolo || mState.musicSolo);
        const voiceSpeaking = maxVoiceLevel > 12;
        const duckFactor = mState.autoDucking && voiceSpeaking ? 0.2 : 1;

        if (musicGainRef.current) {
          const targetMusicGain = musicAudible ? (mState.musicVolume / 100) * duckFactor : 0;
          musicGainRef.current.gain.setTargetAtTime(targetMusicGain, ctx.currentTime, 0.12);
        }

        if (musicAnalyserRef.current) {
          nextLevels['__music__'] = musicAudible ? getRms(musicAnalyserRef.current) : 0;
        }

        if (now - lastUiUpdate > 65) {
          lastUiUpdate = now;
          setLevels(nextLevels);
          setIsDuckingActive(Boolean(mState.autoDucking && voiceSpeaking && musicAudible));
        }
      }
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, []);

  const toggleMusicPlay = async () => {
    const ctx = audioCtxRef.current;
    const musicGain = musicGainRef.current;
    if (!ctx || !musicGain) return;
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }

    if (musicPlaying) {
      if (audioFileElRef.current) {
        audioFileElRef.current.pause();
      }
      if (musicSynthRef.current) {
        musicSynthRef.current.stop();
        musicSynthRef.current = null;
      }
      setMusicPlaying(false);
    } else {
      if (audioFileElRef.current && audioFileElRef.current.src) {
        await audioFileElRef.current.play();
      } else {
        const synth = createAmbientMusicGenerator(ctx);
        synth.node.connect(musicGain);
        musicSynthRef.current = synth;
      }
      setMusicPlaying(true);
    }
  };

  const handleUploadMusic = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    const ctx = audioCtxRef.current;
    const musicGain = musicGainRef.current;
    if (!file || !ctx || !musicGain) return;

    if (ctx.state === 'suspended') await ctx.resume();
    if (musicSynthRef.current) {
      musicSynthRef.current.stop();
      musicSynthRef.current = null;
    }

    if (!audioFileElRef.current) {
      const audioEl = new Audio();
      audioEl.loop = true;
      audioEl.crossOrigin = 'anonymous';
      audioFileElRef.current = audioEl;
      audioFileSourceRef.current = ctx.createMediaElementSource(audioEl);
      audioFileSourceRef.current.connect(musicGain);
    }

    const url = URL.createObjectURL(file);
    audioFileElRef.current.src = url;
    setMusicTitle(file.name.replace(/\.[^/.]+$/, ''));
    await audioFileElRef.current.play();
    setMusicPlaying(true);
  };

  const resumeAudio = () => {
    if (audioCtxRef.current && audioCtxRef.current.state === 'suspended') {
      void audioCtxRef.current.resume();
    }
  };

  return (
    <section
      onMouseDown={resumeAudio}
      className="rounded-xl border border-slate-800 bg-[#13161E] p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 pb-3 mb-4">
        <div className="flex items-center gap-2.5">
          <Volume2 className="w-4 h-4 text-blue-400" />
          <h3 className="font-display text-sm font-semibold text-white">
            Console de Mixage Audio
          </h3>
          <span className="text-xs text-slate-400">
            · {cameras.length + 1} piste{cameras.length > 0 ? 's' : ''}
          </span>
        </div>

        <button
          type="button"
          onClick={() => setAutoDucking((v) => !v)}
          className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
            autoDucking
              ? 'bg-blue-600 text-white hover:bg-blue-500'
              : 'border border-slate-700 bg-[#0B0D12] text-slate-300 hover:text-white'
          }`}
        >
          <Wand2 className="w-3.5 h-3.5" />
          Équilibrage auto Voix / Musique
          {isDuckingActive && (
            <span className="ml-1 rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] text-amber-300">
              Musique à 20 %
            </span>
          )}
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3">
        {cameras.map((cam) => {
          const level = levels[cam.id] || 0;
          return (
            <div
              key={cam.id}
              className="rounded-lg border border-slate-800 bg-[#0B0D12] p-3.5 flex flex-col justify-between gap-3"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-white truncate">{cam.name}</span>
                <span className="font-mono-tabular text-xs text-slate-400 shrink-0">
                  {cam.volume}%
                </span>
              </div>

              {/* Real-time Green/Yellow/Red VU Meter */}
              <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-900 flex">
                <div
                  className={`h-full transition-all duration-75 ${
                    level > 82 ? 'bg-red-500' : level > 58 ? 'bg-amber-400' : 'bg-emerald-500'
                  }`}
                  style={{ width: `${Math.min(100, level)}%` }}
                />
              </div>

              <input
                type="range"
                min={0}
                max={150}
                value={cam.volume}
                onChange={(e) => onUpdateCameraAudio(cam.id, { volume: Number(e.target.value) })}
                aria-label={`Volume ${cam.name}`}
                className="broadcast-slider w-full"
              />

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => onUpdateCameraAudio(cam.id, { isMuted: !cam.isMuted })}
                  className={`flex-1 inline-flex items-center justify-center gap-1 rounded-md py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                    cam.isMuted
                      ? 'bg-red-600 text-white'
                      : 'border border-slate-700 bg-slate-900 text-slate-300 hover:text-white'
                  }`}
                >
                  <VolumeX className="w-3.5 h-3.5" />
                  Muet
                </button>
                <button
                  type="button"
                  onClick={() => onUpdateCameraAudio(cam.id, { isSolo: !cam.isSolo })}
                  className={`flex-1 inline-flex items-center justify-center gap-1 rounded-md py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                    cam.isSolo
                      ? 'bg-amber-500 text-slate-950'
                      : 'border border-slate-700 bg-slate-900 text-slate-300 hover:text-white'
                  }`}
                >
                  <Headphones className="w-3.5 h-3.5" />
                  Solo
                </button>
              </div>
            </div>
          );
        })}

        {/* Dedicated Background Music Channel */}
        <div className="rounded-lg border border-slate-800 bg-[#0B0D12] p-3.5 flex flex-col justify-between gap-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 min-w-0">
              <Music className="w-3.5 h-3.5 text-blue-400 shrink-0" />
              <span className="text-xs font-semibold text-white truncate">
                Musique d&apos;ambiance
              </span>
            </div>
            <span className="font-mono-tabular text-xs text-slate-400 shrink-0">
              {musicVolume}%
            </span>
          </div>

          <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-900 flex">
            <div
              className={`h-full transition-all duration-75 ${
                (levels['__music__'] || 0) > 82
                  ? 'bg-red-500'
                  : (levels['__music__'] || 0) > 58
                    ? 'bg-amber-400'
                    : 'bg-emerald-500'
              }`}
              style={{ width: `${Math.min(100, levels['__music__'] || 0)}%` }}
            />
          </div>

          <input
            type="range"
            min={0}
            max={150}
            value={musicVolume}
            onChange={(e) => setMusicVolume(Number(e.target.value))}
            aria-label="Volume Musique d'ambiance"
            className="broadcast-slider w-full"
          />

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={toggleMusicPlay}
              className={`flex-1 rounded-md py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                musicPlaying
                  ? 'bg-emerald-600 text-white'
                  : 'border border-slate-700 bg-slate-900 text-slate-200 hover:bg-slate-800'
              }`}
            >
              {musicPlaying ? 'Pause' : 'Lire'}
            </button>
            <button
              type="button"
              onClick={() => setMusicMuted((m) => !m)}
              className={`px-2.5 rounded-md py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                musicMuted
                  ? 'bg-red-600 text-white'
                  : 'border border-slate-700 bg-slate-900 text-slate-300 hover:text-white'
              }`}
            >
              Muet
            </button>
            <button
              type="button"
              onClick={() => setMusicSolo((s) => !s)}
              className={`px-2.5 rounded-md py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                musicSolo
                  ? 'bg-amber-500 text-slate-950'
                  : 'border border-slate-700 bg-slate-900 text-slate-300 hover:text-white'
              }`}
            >
              Solo
            </button>
            <label
              title={`Importer un MP3/WAV (${musicTitle})`}
              className="px-2.5 rounded-md py-1.5 border border-slate-700 bg-slate-900 text-slate-300 hover:text-white cursor-pointer inline-flex items-center"
            >
              <Upload className="w-3.5 h-3.5" />
              <input
                type="file"
                accept="audio/*"
                onChange={handleUploadMusic}
                className="hidden"
              />
            </label>
          </div>
        </div>
      </div>
    </section>
  );
}
