import { useState } from 'react';
import AuthModal, { type AuthSuccessPayload } from './components/AuthModal';
import ControlRoom from './components/ControlRoom';
import LandingPage from './components/LandingPage';
import MobileCameraView from './components/MobileCameraView';
import type {
  CameraPreset,
  InvoiceRecord,
  MediaProject,
  RtmpConfigs,
  UserAccount,
} from './types';

function detectInitialCamRoute(): string | null {
  const match = window.location.pathname.match(/^\/cam\/([A-Za-z0-9-]+)$/);
  return match ? match[1].toUpperCase() : null;
}

export default function App() {
  const [mobileRoomCode, setMobileRoomCode] = useState<string | null>(() =>
    detectInitialCamRoute(),
  );
  const [authModalMode, setAuthModalMode] = useState<'register' | 'login' | null>(null);
  const [isLoadingDemo, setIsLoadingDemo] = useState(false);

  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<UserAccount | null>(null);
  const [invoices, setInvoices] = useState<InvoiceRecord[]>([]);
  const [presets, setPresets] = useState<CameraPreset[]>([]);
  const [projects, setProjects] = useState<MediaProject[]>([]);
  const [rtmp, setRtmp] = useState<RtmpConfigs>({
    youtube: { enabled: false, url: 'rtmp://a.rtmp.youtube.com/live2', key: '' },
    facebook: { enabled: false, url: 'rtmps://live-api-s.facebook.com:443/rtmp/', key: '' },
    tiktok: { enabled: false, url: '', key: '' },
  });

  const handleAuthSuccess = (payload: AuthSuccessPayload) => {
    setToken(payload.token);
    setUser(payload.user);
    setInvoices(payload.invoices || []);
    setPresets(payload.presets || []);
    setProjects(payload.projects || []);
    if (payload.rtmp) setRtmp(payload.rtmp);
    setAuthModalMode(null);
  };

  const handleQuickDemoFromLanding = async () => {
    setIsLoadingDemo(true);
    try {
      const res = await fetch('/api/auth/quick-demo', { method: 'POST' });
      if (res.ok) {
        const data = (await res.json()) as AuthSuccessPayload;
        handleAuthSuccess(data);
      }
    } finally {
      setIsLoadingDemo(false);
    }
  };

  // Smartphone Camera Route (/cam/:roomCode)
  if (mobileRoomCode) {
    return (
      <MobileCameraView
        roomCode={mobileRoomCode}
        onExit={
          token
            ? () => {
                setMobileRoomCode(null);
                window.history.pushState({}, '', '/');
              }
            : undefined
        }
      />
    );
  }

  // Authenticated PC Control Room
  if (token && user) {
    return (
      <ControlRoom
        token={token}
        user={user}
        invoices={invoices}
        presets={presets}
        projects={projects}
        rtmp={rtmp}
        onUserUpdated={(nextUser, nextInvoices) => {
          setUser(nextUser);
          if (nextInvoices) setInvoices(nextInvoices);
        }}
        onProjectsUpdated={setProjects}
        onRtmpUpdated={setRtmp}
        onPresetsUpdated={setPresets}
        onOpenMobileSimulator={() => {}}
        onLogout={() => {
          setToken(null);
          setUser(null);
        }}
      />
    );
  }

  // French SaaS Landing Page
  return (
    <>
      <LandingPage
        onOpenAuth={(mode) => setAuthModalMode(mode)}
        onQuickDemo={handleQuickDemoFromLanding}
        isLoadingDemo={isLoadingDemo}
      />
      {authModalMode && (
        <AuthModal
          initialMode={authModalMode}
          onClose={() => setAuthModalMode(null)}
          onSuccess={handleAuthSuccess}
        />
      )}
    </>
  );
}
