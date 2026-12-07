import { useEffect, useRef, useState } from 'react';
import {
  Download,
  Edit3,
  Film,
  Play,
  Scissors,
  Square,
  Trash2,
  Type,
  Upload,
} from 'lucide-react';
import type { MediaProject } from '../types';
import { deleteVideoBlob, getVideoBlob, saveVideoBlob } from '../utils/mediaStorage';

interface MediaEditorViewProps {
  token: string;
  projects: MediaProject[];
  onProjectsChange: (projects: MediaProject[]) => void;
  onConsumeExport: () => Promise<boolean>;
}

const TEMPLATES = [
  { id: 'reel', label: 'Réel (30 sec)', targetSec: 30, format: '9:16' as const },
  { id: 'resume', label: 'Résumé (1 min)', targetSec: 60, format: '9:16' as const },
  { id: 'vlog', label: 'Vlog (3 min)', targetSec: 180, format: '16:9' as const },
];

export default function MediaEditorView({
  token,
  projects,
  onProjectsChange,
  onConsumeExport,
}: MediaEditorViewProps) {
  const [selectedId, setSelectedId] = useState<string | null>(projects[0]?.id || null);
  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameText, setRenameText] = useState('');
  const [panX, setPanX] = useState(50); // 0 to 100% for 9:16 crop
  const [selectedTemplate, setSelectedTemplate] = useState<string>('reel');
  const [isExporting, setIsExporting] = useState(false);
  const [exportProgress, setExportProgress] = useState(0);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const videoPlayerRef = useRef<HTMLVideoElement | null>(null);
  const selectedProject = projects.find((p) => p.id === selectedId) || null;

  useEffect(() => {
    if (!selectedId && projects.length > 0) {
      setSelectedId(projects[0].id);
    }
  }, [projects, selectedId]);

  useEffect(() => {
    let activeUrl: string | null = null;
    const loadBlob = async () => {
      if (!selectedId) {
        setVideoUrl(null);
        return;
      }
      const blob = await getVideoBlob(selectedId);
      if (blob) {
        activeUrl = URL.createObjectURL(blob);
        setVideoUrl(activeUrl);
      } else {
        setVideoUrl(null);
      }
    };
    void loadBlob();
    return () => {
      if (activeUrl) URL.revokeObjectURL(activeUrl);
    };
  }, [selectedId]);

  useEffect(() => {
    if (videoPlayerRef.current && selectedProject) {
      videoPlayerRef.current.playbackRate = selectedProject.speed;
    }
  }, [selectedProject]);

  const updateProject = async (id: string, patch: Partial<MediaProject>) => {
    const next = projects.map((p) => (p.id === id ? { ...p, ...patch } : p));
    onProjectsChange(next);
    try {
      await fetch(`/api/projects/${id}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(patch),
      });
    } catch {
      // ignore offline sync error
    }
  };

  const handleImportClip = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const tempUrl = URL.createObjectURL(file);
    const probe = document.createElement('video');
    probe.preload = 'metadata';
    probe.src = tempUrl;

    probe.onloadedmetadata = async () => {
      const duration = Math.max(1, Math.round(probe.duration || 10));
      URL.revokeObjectURL(tempUrl);

      const id = `med_${Date.now()}`;
      const newProject: MediaProject = {
        id,
        userId: '',
        title: file.name.replace(/\.[^/.]+$/, ''),
        durationSec: duration,
        createdAt: new Date().toISOString(),
        format: '16:9',
        trimStart: 0,
        trimEnd: duration,
        lowerThirdText: '',
        speed: 1,
        sourceType: 'import',
      };

      await saveVideoBlob(id, file);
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
        onProjectsChange([data.project as MediaProject, ...projects]);
        setSelectedId(id);
      }
    };
  };

  const handleDelete = async (id: string) => {
    await deleteVideoBlob(id);
    onProjectsChange(projects.filter((p) => p.id !== id));
    if (selectedId === id) setSelectedId(null);
    await fetch(`/api/projects/${id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    });
  };

  const handleApplyTemplate = (tplId: string) => {
    setSelectedTemplate(tplId);
    const tpl = TEMPLATES.find((t) => t.id === tplId);
    if (tpl && selectedProject) {
      void updateProject(selectedProject.id, { format: tpl.format });
    }
  };

  const handleExportVideo = async () => {
    if (!selectedProject || !videoUrl) return;
    const allowed = await onConsumeExport();
    if (!allowed) return;

    setIsExporting(true);
    setExportProgress(5);
    setStatusMessage('Préparation du rendu vidéo en cours...');

    try {
      const sourceVideo = document.createElement('video');
      sourceVideo.src = videoUrl;
      sourceVideo.muted = false;
      sourceVideo.playsInline = true;
      await new Promise<void>((resolve) => {
        sourceVideo.onloadeddata = () => resolve();
      });

      const isVertical = selectedProject.format === '9:16';
      const outW = isVertical ? 720 : 1280;
      const outH = isVertical ? 1280 : 720;

      const canvas = document.createElement('canvas');
      canvas.width = outW;
      canvas.height = outH;
      const ctx = canvas.getContext('2d')!;

      const trimStart = Math.max(0, selectedProject.trimStart);
      const trimEnd = Math.min(
        selectedProject.durationSec || sourceVideo.duration,
        Math.max(trimStart + 1, selectedProject.trimEnd || sourceVideo.duration),
      );
      const span = Math.max(1, trimEnd - trimStart);

      sourceVideo.currentTime = trimStart;
      sourceVideo.playbackRate = selectedProject.speed;

      await new Promise<void>((resolve) => {
        sourceVideo.onseeked = () => resolve();
      });

      const stream = canvas.captureStream(30);
      // Capture audio if available via captureStream on video element
      const mediaEl = sourceVideo as HTMLVideoElement & {
        captureStream?: () => MediaStream;
      };
      if (typeof mediaEl.captureStream === 'function') {
        const audioTracks = mediaEl.captureStream().getAudioTracks();
        audioTracks.forEach((t) => stream.addTrack(t));
      }

      const mimeType = MediaRecorder.isTypeSupported('video/webm;codecs=vp9,opus')
        ? 'video/webm;codecs=vp9,opus'
        : 'video/webm';
      const recorder = new MediaRecorder(stream, { mimeType });
      const chunks: Blob[] = [];
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunks.push(e.data);
      };

      const exportDone = new Promise<Blob>((resolve) => {
        recorder.onstop = () => {
          resolve(new Blob(chunks, { type: 'video/webm' }));
        };
      });

      recorder.start(200);
      await sourceVideo.play();

      let raf = 0;
      const drawFrame = () => {
        ctx.fillStyle = '#0B0D12';
        ctx.fillRect(0, 0, outW, outH);

        const vw = sourceVideo.videoWidth || 1280;
        const vh = sourceVideo.videoHeight || 720;

        if (isVertical) {
          // Crop 9:16 from source using panX
          const cropW = Math.min(vw, (vh * 9) / 16);
          const maxOffset = Math.max(0, vw - cropW);
          const sx = (panX / 100) * maxOffset;
          ctx.drawImage(sourceVideo, sx, 0, cropW, vh, 0, 0, outW, outH);
        } else {
          ctx.drawImage(sourceVideo, 0, 0, vw, vh, 0, 0, outW, outH);
        }

        // Lower-third title overlay
        if (selectedProject.lowerThirdText.trim()) {
          ctx.fillStyle = 'rgba(11, 13, 18, 0.85)';
          const boxH = isVertical ? 96 : 74;
          const boxY = outH - boxH - (isVertical ? 110 : 42);
          ctx.fillRect(36, boxY, outW - 72, boxH);
          ctx.fillStyle = '#2563EB';
          ctx.fillRect(36, boxY, 6, boxH);
          ctx.fillStyle = '#FFFFFF';
          ctx.font = `600 ${isVertical ? 28 : 26}px "Outfit", sans-serif`;
          ctx.fillText(selectedProject.lowerThirdText.trim(), 58, boxY + (isVertical ? 56 : 46));
        }

        const pct = Math.min(
          99,
          Math.round(((sourceVideo.currentTime - trimStart) / span) * 100),
        );
        setExportProgress(pct);

        if (sourceVideo.currentTime >= trimEnd || sourceVideo.ended) {
          sourceVideo.pause();
          recorder.stop();
          return;
        }
        raf = requestAnimationFrame(drawFrame);
      };

      raf = requestAnimationFrame(drawFrame);
      const renderedBlob = await exportDone;
      cancelAnimationFrame(raf);

      setExportProgress(100);
      const dlUrl = URL.createObjectURL(renderedBlob);
      const a = document.createElement('a');
      a.href = dlUrl;
      a.download = `${selectedProject.title.replace(/\s+/g, '_')}_${selectedProject.format.replace(':', 'x')}.webm`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(dlUrl);
      setStatusMessage('Export vidéo téléchargé avec succès.');
    } catch {
      setStatusMessage("Erreur pendant l'export vidéo.");
    } finally {
      setIsExporting(false);
    }
  };

  const formatTime = (s: number) => {
    const mins = Math.floor(s / 60);
    const secs = Math.floor(s % 60);
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  };

  const activeTemplate = TEMPLATES.find((t) => t.id === selectedTemplate) || TEMPLATES[0];
  const trimmedDuration = selectedProject
    ? Math.max(0, (selectedProject.trimEnd - selectedProject.trimStart) / selectedProject.speed)
    : 0;
  const targetRatioPct = Math.min(100, Math.round((trimmedDuration / activeTemplate.targetSec) * 100));

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      {/* Left Column: Media Library */}
      <div className="lg:col-span-4 rounded-xl border border-slate-800 bg-[#13161E] p-4 flex flex-col gap-4">
        <div className="flex items-center justify-between border-b border-slate-800 pb-3">
          <div>
            <h2 className="font-display text-base font-bold text-white">Bibliothèque des médias</h2>
            <p className="text-xs text-slate-400">
              {projects.length} média{projects.length > 1 ? 's' : ''}
            </p>
          </div>
          <label className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-500 transition-colors cursor-pointer">
            <Upload className="w-3.5 h-3.5" />
            Importer
            <input type="file" accept="video/*" onChange={handleImportClip} className="hidden" />
          </label>
        </div>

        {projects.length === 0 ? (
          <div className="rounded-lg border border-dashed border-slate-700 bg-[#0B0D12] p-6 text-center space-y-2">
            <Film className="w-7 h-7 text-slate-500 mx-auto" />
            <p className="text-sm font-medium text-slate-200">Aucun direct enregistré</p>
            <p className="text-xs text-slate-400">
              Lancez un enregistrement depuis la Régie Live ou importez un fichier vidéo pour commencer le montage.
            </p>
          </div>
        ) : (
          <div className="space-y-2 max-h-[540px] overflow-y-auto pr-1">
            {projects.map((p) => {
              const isSelected = p.id === selectedId;
              return (
                <div
                  key={p.id}
                  onClick={() => setSelectedId(p.id)}
                  className={`rounded-lg border p-3 transition-colors cursor-pointer ${
                    isSelected
                      ? 'border-blue-500 bg-blue-600/10'
                      : 'border-slate-800 bg-[#0B0D12] hover:border-slate-700'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    {renamingId === p.id ? (
                      <input
                        type="text"
                        autoFocus
                        value={renameText}
                        onClick={(e) => e.stopPropagation()}
                        onChange={(e) => setRenameText(e.target.value)}
                        onBlur={() => {
                          if (renameText.trim()) {
                            void updateProject(p.id, { title: renameText.trim() });
                          }
                          setRenamingId(null);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            if (renameText.trim()) {
                              void updateProject(p.id, { title: renameText.trim() });
                            }
                            setRenamingId(null);
                          }
                        }}
                        className="w-full rounded border border-blue-500 bg-[#13161E] px-2 py-1 text-xs text-white focus:outline-none"
                      />
                    ) : (
                      <p className="text-sm font-medium text-white truncate">{p.title}</p>
                    )}

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        aria-label="Renommer"
                        onClick={(e) => {
                          e.stopPropagation();
                          setRenamingId(p.id);
                          setRenameText(p.title);
                        }}
                        className="p-1 text-slate-400 hover:text-white cursor-pointer"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        aria-label="Supprimer"
                        onClick={(e) => {
                          e.stopPropagation();
                          void handleDelete(p.id);
                        }}
                        className="p-1 text-slate-400 hover:text-red-400 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                  <div className="mt-1.5 flex items-center gap-2 text-xs text-slate-400 font-mono-tabular">
                    <span>{formatTime(p.durationSec)}</span>
                    <span aria-hidden="true">·</span>
                    <span>{p.format}</span>
                    <span aria-hidden="true">·</span>
                    <span>{p.sourceType === 'recording' ? 'Direct' : 'Import'}</span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Right Column: Express Video Editor */}
      <div className="lg:col-span-8 rounded-xl border border-slate-800 bg-[#13161E] p-5 space-y-5">
        {!selectedProject ? (
          <div className="h-96 flex flex-col items-center justify-center text-center text-slate-400 space-y-2">
            <Scissors className="w-8 h-8 text-slate-600" />
            <p className="text-sm font-medium text-slate-300">
              Sélectionnez un média dans la bibliothèque pour l&apos;éditer
            </p>
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 pb-4">
              <div>
                <h2 className="font-display text-lg font-bold text-white">
                  Montage Express · {selectedProject.title}
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  Recadrage instantané, découpe, bandeau titre et exportation
                </p>
              </div>

              {/* Format Switcher 16:9 / 9:16 */}
              <div className="flex items-center gap-1 rounded-lg bg-[#0B0D12] p-1 border border-slate-800">
                <button
                  type="button"
                  onClick={() => void updateProject(selectedProject.id, { format: '16:9' })}
                  className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                    selectedProject.format === '16:9'
                      ? 'bg-blue-600 text-white'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  16:9 Horizontal (YouTube)
                </button>
                <button
                  type="button"
                  onClick={() => void updateProject(selectedProject.id, { format: '9:16' })}
                  className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                    selectedProject.format === '9:16'
                      ? 'bg-blue-600 text-white'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  9:16 Vertical (Reels / TikTok)
                </button>
              </div>
            </div>

            {/* Video Preview Viewport */}
            <div className="flex justify-center rounded-xl border border-slate-800 bg-[#07090D] p-4">
              <div
                className={`relative overflow-hidden rounded-lg bg-black border border-slate-800 ${
                  selectedProject.format === '9:16' ? 'w-[240px] aspect-[9/16]' : 'w-full max-w-2xl aspect-video'
                }`}
              >
                {videoUrl ? (
                  <video
                    ref={videoPlayerRef}
                    src={videoUrl}
                    controls
                    playsInline
                    className="h-full w-full object-cover"
                    style={
                      selectedProject.format === '9:16'
                        ? { objectPosition: `${panX}% center` }
                        : undefined
                    }
                  />
                ) : (
                  <div className="h-full w-full flex items-center justify-center text-xs text-slate-500">
                    Flux vidéo introuvable dans le cache local
                  </div>
                )}

                {selectedProject.lowerThirdText.trim() && (
                  <div className="pointer-events-none absolute bottom-10 left-3 right-3 rounded bg-[#0B0D12]/85 border-l-4 border-blue-500 px-3 py-1.5 text-xs font-semibold text-white">
                    {selectedProject.lowerThirdText}
                  </div>
                )}
              </div>
            </div>

            {/* Target Duration Templates */}
            <div className="rounded-lg border border-slate-800 bg-[#0B0D12] p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <span className="text-xs font-semibold text-slate-300">
                  Modèles préconfigurés
                </span>
                <div className="flex items-center gap-2">
                  {TEMPLATES.map((tpl) => (
                    <button
                      key={tpl.id}
                      type="button"
                      onClick={() => handleApplyTemplate(tpl.id)}
                      className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer ${
                        selectedTemplate === tpl.id
                          ? 'bg-blue-600 text-white'
                          : 'border border-slate-700 bg-[#13161E] text-slate-300 hover:text-white'
                      }`}
                    >
                      {tpl.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex justify-between text-xs text-slate-400 font-mono-tabular">
                  <span>Durée finale estimée : {formatTime(trimmedDuration)}</span>
                  <span>Cible : {formatTime(activeTemplate.targetSec)}</span>
                </div>
                <div className="h-2 w-full rounded-full bg-slate-900 overflow-hidden">
                  <div
                    className={`h-full transition-all ${
                      trimmedDuration > activeTemplate.targetSec ? 'bg-amber-500' : 'bg-emerald-500'
                    }`}
                    style={{ width: `${targetRatioPct}%` }}
                  />
                </div>
              </div>
            </div>

            {/* Quick Tools Grid */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* Trim Start / End */}
              <div className="rounded-lg border border-slate-800 bg-[#0B0D12] p-4 space-y-3">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-white">Découpe début / fin</span>
                  <span className="font-mono-tabular text-slate-400">
                    {formatTime(selectedProject.trimStart)} →{' '}
                    {formatTime(selectedProject.trimEnd || selectedProject.durationSec)}
                  </span>
                </div>
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">
                    Début ({formatTime(selectedProject.trimStart)})
                  </label>
                  <input
                    type="range"
                    min={0}
                    max={Math.max(0, (selectedProject.trimEnd || selectedProject.durationSec) - 1)}
                    value={selectedProject.trimStart}
                    onChange={(e) =>
                      void updateProject(selectedProject.id, { trimStart: Number(e.target.value) })
                    }
                    className="broadcast-slider w-full"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">
                    Fin ({formatTime(selectedProject.trimEnd || selectedProject.durationSec)})
                  </label>
                  <input
                    type="range"
                    min={selectedProject.trimStart + 1}
                    max={Math.max(1, selectedProject.durationSec)}
                    value={selectedProject.trimEnd || selectedProject.durationSec}
                    onChange={(e) =>
                      void updateProject(selectedProject.id, { trimEnd: Number(e.target.value) })
                    }
                    className="broadcast-slider w-full"
                  />
                </div>
                {selectedProject.format === '9:16' && (
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">
                      Cadrage horizontal 9:16 ({panX}%)
                    </label>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      value={panX}
                      onChange={(e) => setPanX(Number(e.target.value))}
                      className="broadcast-slider w-full"
                    />
                  </div>
                )}
              </div>

              {/* Lower Third & Speed */}
              <div className="rounded-lg border border-slate-800 bg-[#0B0D12] p-4 space-y-4">
                <div>
                  <label className="flex items-center gap-1.5 text-xs font-semibold text-white mb-1.5">
                    <Type className="w-3.5 h-3.5 text-blue-400" />
                    Bandeau titre incrusté en bas d&apos;écran
                  </label>
                  <input
                    type="text"
                    value={selectedProject.lowerThirdText}
                    onChange={(e) =>
                      void updateProject(selectedProject.id, { lowerThirdText: e.target.value })
                    }
                    placeholder="Ex. Camille Laurent · Fondatrice Studio"
                    maxLength={80}
                    className="w-full rounded-lg border border-slate-700 bg-[#13161E] px-3 py-2 text-xs text-white focus:border-blue-500 focus:outline-none"
                  />
                </div>

                <div>
                  <span className="block text-xs font-semibold text-white mb-1.5">
                    Vitesse de lecture et d&apos;export
                  </span>
                  <div className="grid grid-cols-3 gap-2">
                    {([1, 1.25, 1.5] as const).map((spd) => (
                      <button
                        key={spd}
                        type="button"
                        onClick={() => void updateProject(selectedProject.id, { speed: spd })}
                        className={`rounded-md py-1.5 text-xs font-mono-tabular font-semibold transition-colors cursor-pointer ${
                          selectedProject.speed === spd
                            ? 'bg-blue-600 text-white'
                            : 'border border-slate-700 bg-[#13161E] text-slate-300 hover:text-white'
                        }`}
                      >
                        {spd}x
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>

            {statusMessage && (
              <div className="rounded-lg border border-slate-700 bg-[#0B0D12] px-4 py-2.5 text-xs text-slate-200 flex items-center justify-between">
                <span>{statusMessage}</span>
                {isExporting && <span className="font-mono-tabular text-blue-400">{exportProgress}%</span>}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-end gap-3 border-t border-slate-800 pt-4">
              {videoUrl && (
                <button
                  type="button"
                  onClick={() => {
                    if (!videoPlayerRef.current) return;
                    if (videoPlayerRef.current.paused) {
                      videoPlayerRef.current.currentTime = selectedProject.trimStart;
                      void videoPlayerRef.current.play();
                    } else {
                      videoPlayerRef.current.pause();
                    }
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-4 py-2.5 text-xs font-semibold text-white hover:bg-slate-800 cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5" />
                  Prévisualiser l&apos;extrait
                </button>
              )}

              <button
                type="button"
                disabled={!videoUrl || isExporting}
                onClick={handleExportVideo}
                className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-5 py-2.5 text-xs font-semibold text-white hover:bg-blue-500 transition-colors cursor-pointer disabled:opacity-60"
              >
                {isExporting ? <Square className="w-3.5 h-3.5" /> : <Download className="w-3.5 h-3.5" />}
                {isExporting ? `Exportation (${exportProgress}%)...` : 'Exporter la vidéo (.webm)'}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
