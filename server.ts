import crypto from 'crypto';
import dotenv from 'dotenv';
import express from 'express';
import http from 'http';
import path from 'path';
import { Server as SocketIOServer } from 'socket.io';
import { createServer as createViteServer } from 'vite';
import {
  createDefaultRtmp,
  loadDb,
  saveDb,
  type StoredInvoice,
  type StoredProject,
  type StoredUser,
} from './server/db.ts';

dotenv.config();

const PORT = Number(process.env.PORT || 3000);
const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');

interface RoomCamera {
  id: string;
  socketId: string;
  name: string;
  connectedAt: string;
  framingGuide: boolean;
  ghostDataUrl?: string;
}

interface RoomState {
  roomCode: string;
  hostSocketId: string | null;
  hostUserId: string | null;
  programCameraId: string | null;
  previewCameraId: string | null;
  isRecording: boolean;
  cameras: Map<string, RoomCamera>;
}

const rooms = new Map<string, RoomState>();

function sanitizeUser(u: StoredUser) {
  return {
    id: u.id,
    email: u.email,
    name: u.name,
    createdAt: u.createdAt,
    trialEndsAt: u.trialEndsAt,
    plan: u.plan,
    exportsUsed: u.exportsUsed,
    maxTrialExports: u.maxTrialExports,
    cardLast4: u.cardLast4,
    renewalDate: u.renewalDate,
  };
}

function hashPassword(password: string, salt: string): string {
  return crypto.scryptSync(password, salt, 64).toString('hex');
}

function verifyPassword(password: string, salt: string, storedHash: string): boolean {
  const derived = crypto.scryptSync(password, salt, 64);
  const target = Buffer.from(storedHash, 'hex');
  if (derived.length !== target.length) return false;
  return crypto.timingSafeEqual(derived, target);
}

function signToken(userId: string): string {
  const payload = Buffer.from(
    JSON.stringify({ userId, exp: Date.now() + 1000 * 60 * 60 * 24 * 14 }),
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

function verifyToken(token: string): string | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  const expectedSig = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      userId: string;
      exp: number;
    };
    if (!parsed.userId || Date.now() > parsed.exp) return null;
    return parsed.userId;
  } catch {
    return null;
  }
}

function getAuthUser(req: express.Request): StoredUser | null {
  const auth = req.headers.authorization;
  if (!auth || !auth.startsWith('Bearer ')) return null;
  const token = auth.slice(7).trim();
  const userId = verifyToken(token);
  if (!userId) return null;
  const db = loadDb();
  return db.users.find((u) => u.id === userId) || null;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getOrCreateRoom(roomCode: string): RoomState {
  const normalized = roomCode.trim().toUpperCase();
  let room = rooms.get(normalized);
  if (!room) {
    room = {
      roomCode: normalized,
      hostSocketId: null,
      hostUserId: null,
      programCameraId: null,
      previewCameraId: null,
      isRecording: false,
      cameras: new Map(),
    };
    rooms.set(normalized, room);
  }
  return room;
}

function serializeRoomCameras(room: RoomState): RoomCamera[] {
  return Array.from(room.cameras.values());
}

async function startServer() {
  const app = express();
  const httpServer = http.createServer(app);
  const io = new SocketIOServer(httpServer, {
    cors: {
      origin: true,
      methods: ['GET', 'POST'],
    },
    maxHttpBufferSize: 5e6,
  });

  app.use(express.json({ limit: '5mb' }));

  // Auth: Register with automatic 30-day free trial
  app.post('/api/auth/register', (req, res) => {
    const { email, password, name } = req.body as {
      email?: string;
      password?: string;
      name?: string;
    };
    const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
    const cleanName = typeof name === 'string' && name.trim() ? name.trim() : 'Réalisateur Studio';
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return res.status(400).json({ error: 'Adresse e-mail invalide.' });
    }
    if (typeof password !== 'string' || password.length < 6) {
      return res.status(400).json({ error: 'Le mot de passe doit contenir au moins 6 caractères.' });
    }

    const db = loadDb();
    if (db.users.some((u) => u.email === cleanEmail)) {
      return res.status(409).json({ error: 'Un compte existe déjà avec cette adresse e-mail.' });
    }

    const now = new Date();
    const trialEnds = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
    const salt = crypto.randomBytes(16).toString('hex');
    const newUser: StoredUser = {
      id: `usr_${crypto.randomBytes(8).toString('hex')}`,
      email: cleanEmail,
      name: cleanName.slice(0, 60),
      passwordHash: hashPassword(password, salt),
      salt,
      createdAt: now.toISOString(),
      trialEndsAt: trialEnds.toISOString(),
      plan: 'trial',
      exportsUsed: 0,
      maxTrialExports: 3,
    };

    db.users.push(newUser);
    db.rtmpByUser[newUser.id] = createDefaultRtmp();
    saveDb(db);

    const token = signToken(newUser.id);
    return res.status(201).json({
      token,
      user: sanitizeUser(newUser),
      invoices: [],
      presets: [],
      projects: [],
      rtmp: db.rtmpByUser[newUser.id],
    });
  });

  // Auth: Login
  app.post('/api/auth/login', (req, res) => {
    const { email, password } = req.body as { email?: string; password?: string };
    const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
    if (!cleanEmail || typeof password !== 'string') {
      return res.status(400).json({ error: 'Identifiants requis.' });
    }

    const db = loadDb();
    const user = db.users.find((u) => u.email === cleanEmail);
    if (!user || !verifyPassword(password, user.salt, user.passwordHash)) {
      return res.status(401).json({ error: 'E-mail ou mot de passe incorrect.' });
    }

    const token = signToken(user.id);
    const invoices = db.invoices.filter((i) => i.userId === user.id);
    const presets = Object.values(db.presetsByUser[user.id] || {});
    const projects = db.projects.filter((p) => p.userId === user.id);
    const rtmp = db.rtmpByUser[user.id] || createDefaultRtmp();

    return res.json({
      token,
      user: sanitizeUser(user),
      invoices,
      presets,
      projects,
      rtmp,
    });
  });

  // Auth: Quick Demo / Instant 30-day Trial Account
  app.post('/api/auth/quick-demo', (_req, res) => {
    const db = loadDb();
    const demoEmail = 'realisateur@studiolive.fr';
    let user = db.users.find((u) => u.email === demoEmail);

    if (!user) {
      const now = new Date();
      const trialEnds = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
      const salt = crypto.randomBytes(16).toString('hex');
      user = {
        id: `usr_${crypto.randomBytes(8).toString('hex')}`,
        email: demoEmail,
        name: 'Camille Laurent (Régie Démo)',
        passwordHash: hashPassword(crypto.randomBytes(16).toString('hex'), salt),
        salt,
        createdAt: now.toISOString(),
        trialEndsAt: trialEnds.toISOString(),
        plan: 'trial',
        exportsUsed: 0,
        maxTrialExports: 3,
      };
      db.users.push(user);
      db.rtmpByUser[user.id] = createDefaultRtmp();
      saveDb(db);
    }

    const token = signToken(user.id);
    const invoices = db.invoices.filter((i) => i.userId === user.id);
    const presets = Object.values(db.presetsByUser[user.id] || {});
    const projects = db.projects.filter((p) => p.userId === user.id);
    const rtmp = db.rtmpByUser[user.id] || createDefaultRtmp();

    return res.json({
      token,
      user: sanitizeUser(user),
      invoices,
      presets,
      projects,
      rtmp,
    });
  });

  // Auth: Current session
  app.get('/api/auth/me', (req, res) => {
    const user = getAuthUser(req);
    if (!user) return res.status(401).json({ error: 'Non authentifié.' });
    const db = loadDb();
    return res.json({
      user: sanitizeUser(user),
      invoices: db.invoices.filter((i) => i.userId === user.id),
      presets: Object.values(db.presetsByUser[user.id] || {}),
      projects: db.projects.filter((p) => p.userId === user.id),
      rtmp: db.rtmpByUser[user.id] || createDefaultRtmp(),
    });
  });

  // Billing: Subscribe 20 €/mois (Stripe-ready simulated checkout)
  app.post('/api/billing/subscribe', (req, res) => {
    const user = getAuthUser(req);
    if (!user) return res.status(401).json({ error: 'Non authentifié.' });

    const { cardNumber, expiry, cvc, holderName } = req.body as {
      cardNumber?: string;
      expiry?: string;
      cvc?: string;
      holderName?: string;
    };

    const digits = (cardNumber || '').replace(/\D/g, '');
    if (digits.length < 13 || digits.length > 19) {
      return res.status(400).json({ error: 'Numéro de carte invalide.' });
    }
    if (!expiry || !/^\d{2}\/\d{2}$/.test(expiry.trim())) {
      return res.status(400).json({ error: "Date d'expiration invalide (MM/AA)." });
    }
    if (!cvc || !/^\d{3,4}$/.test(cvc.trim())) {
      return res.status(400).json({ error: 'Cryptogramme visuel (CVC) invalide.' });
    }
    if (!holderName || holderName.trim().length < 2) {
      return res.status(400).json({ error: 'Nom du titulaire requis.' });
    }

    const db = loadDb();
    const target = db.users.find((u) => u.id === user.id);
    if (!target) return res.status(404).json({ error: 'Utilisateur introuvable.' });

    const now = new Date();
    const renewal = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
    target.plan = 'active';
    target.cardLast4 = digits.slice(-4);
    target.renewalDate = renewal.toISOString();

    const invoice: StoredInvoice = {
      id: `inv_${crypto.randomBytes(6).toString('hex')}`,
      userId: target.id,
      date: now.toISOString(),
      amountEur: 20,
      description: 'Abonnement StudioLive Pro — Mensuel sans engagement',
      status: 'Payée',
      reference: `SL-${now.getFullYear()}-${String(db.invoices.length + 101).padStart(4, '0')}`,
    };
    db.invoices.unshift(invoice);
    saveDb(db);

    return res.json({
      user: sanitizeUser(target),
      invoices: db.invoices.filter((i) => i.userId === target.id),
    });
  });

  app.post('/api/billing/cancel', (req, res) => {
    const user = getAuthUser(req);
    if (!user) return res.status(401).json({ error: 'Non authentifié.' });
    const db = loadDb();
    const target = db.users.find((u) => u.id === user.id);
    if (!target) return res.status(404).json({ error: 'Utilisateur introuvable.' });
    target.plan = 'trial';
    target.renewalDate = undefined;
    saveDb(db);
    return res.json({ user: sanitizeUser(target) });
  });

  // Download Invoice HTML
  app.get('/api/invoices/:id/download', (req, res) => {
    const user = getAuthUser(req);
    if (!user) return res.status(401).json({ error: 'Non authentifié.' });
    const db = loadDb();
    const invoice = db.invoices.find((i) => i.id === req.params.id && i.userId === user.id);
    if (!invoice) return res.status(404).json({ error: 'Facture introuvable.' });

    const formattedDate = new Date(invoice.date).toLocaleDateString('fr-FR', {
      day: '2-digit',
      month: 'long',
      year: 'numeric',
    });

    const html = `<!DOCTYPE html>
<html lang="fr">
<head>
<meta charset="UTF-8" />
<title>Facture ${escapeHtml(invoice.reference)} - StudioLive</title>
<style>
  body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; color: #0f172a; max-width: 720px; margin: 40px auto; padding: 32px; border: 1px solid #e2e8f0; border-radius: 12px; }
  .head { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 1px solid #e2e8f0; padding-bottom: 20px; margin-bottom: 24px; }
  h1 { margin: 0; font-size: 22px; }
  table { width: 100%; border-collapse: collapse; margin-top: 24px; }
  th, td { text-align: left; padding: 12px 8px; border-bottom: 1px solid #e2e8f0; font-size: 14px; }
  .total { font-size: 18px; font-weight: 700; text-align: right; margin-top: 20px; }
</style>
</head>
<body>
  <div class="head">
    <div>
      <h1>StudioLive</h1>
      <p style="color:#475569;margin:4px 0 0;">Régie vidéo multi-caméras cloud</p>
    </div>
    <div style="text-align:right;">
      <strong>Facture ${escapeHtml(invoice.reference)}</strong><br/>
      <span>Date : ${escapeHtml(formattedDate)}</span><br/>
      <span>Statut : ${escapeHtml(invoice.status)}</span>
    </div>
  </div>
  <div>
    <strong>Facturé à :</strong><br/>
    ${escapeHtml(user.name)}<br/>
    ${escapeHtml(user.email)}
  </div>
  <table>
    <thead>
      <tr><th>Désignation</th><th>Montant HT</th><th>TVA (20%)</th><th>Total TTC</th></tr>
    </thead>
    <tbody>
      <tr>
        <td>${escapeHtml(invoice.description)}</td>
        <td>16,67 €</td>
        <td>3,33 €</td>
        <td>${invoice.amountEur.toFixed(2).replace('.', ',')} €</td>
      </tr>
    </tbody>
  </table>
  <div class="total">Total réglé : ${invoice.amountEur.toFixed(2).replace('.', ',')} € TTC</div>
</body>
</html>`;

    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="Facture-${invoice.reference}.html"`);
    return res.send(html);
  });

  // Trial Guard: Consume Export Quota
  app.post('/api/exports/consume', (req, res) => {
    const user = getAuthUser(req);
    if (!user) return res.status(401).json({ error: 'Non authentifié.' });
    const db = loadDb();
    const target = db.users.find((u) => u.id === user.id);
    if (!target) return res.status(404).json({ error: 'Utilisateur introuvable.' });

    if (target.plan === 'active') {
      target.exportsUsed += 1;
      saveDb(db);
      return res.json({ allowed: true, user: sanitizeUser(target) });
    }

    const trialExpired = Date.now() > new Date(target.trialEndsAt).getTime();
    if (trialExpired) {
      return res.status(403).json({
        allowed: false,
        reason: 'TRIAL_EXPIRED',
        error: 'Votre essai gratuit de 30 jours est terminé. Passez à StudioLive Pro (20 €/mois) pour continuer.',
      });
    }

    if (target.exportsUsed >= target.maxTrialExports) {
      return res.status(403).json({
        allowed: false,
        reason: 'EXPORT_LIMIT_REACHED',
        error: "Vous avez atteint la limite de 3 exports vidéo complets de l'essai gratuit.",
      });
    }

    target.exportsUsed += 1;
    saveDb(db);
    return res.json({ allowed: true, user: sanitizeUser(target) });
  });

  // Framing Preset: Save / List
  app.post('/api/cameras/preset', (req, res) => {
    const user = getAuthUser(req);
    if (!user) return res.status(401).json({ error: 'Non authentifié.' });
    const { cameraName, ghostDataUrl } = req.body as {
      cameraName?: string;
      ghostDataUrl?: string;
    };
    if (!cameraName || typeof ghostDataUrl !== 'string' || !ghostDataUrl.startsWith('data:image/')) {
      return res.status(400).json({ error: 'Données de cadrage invalides.' });
    }

    const db = loadDb();
    if (!db.presetsByUser[user.id]) {
      db.presetsByUser[user.id] = {};
    }
    const cleanKey = cameraName.trim().toLowerCase();
    db.presetsByUser[user.id][cleanKey] = {
      cameraName: cameraName.trim(),
      ghostDataUrl,
      updatedAt: new Date().toISOString(),
    };
    saveDb(db);

    return res.json({
      preset: db.presetsByUser[user.id][cleanKey],
      presets: Object.values(db.presetsByUser[user.id]),
    });
  });

  // Projects CRUD
  app.post('/api/projects', (req, res) => {
    const user = getAuthUser(req);
    if (!user) return res.status(401).json({ error: 'Non authentifié.' });
    const body = req.body as Partial<StoredProject>;
    if (!body.id || !body.title) {
      return res.status(400).json({ error: 'Identifiant et titre requis.' });
    }
    const db = loadDb();
    const project: StoredProject = {
      id: String(body.id),
      userId: user.id,
      title: String(body.title).slice(0, 120),
      durationSec: Number(body.durationSec || 0),
      createdAt: body.createdAt || new Date().toISOString(),
      format: body.format === '9:16' ? '9:16' : '16:9',
      trimStart: Number(body.trimStart || 0),
      trimEnd: Number(body.trimEnd || body.durationSec || 0),
      lowerThirdText: typeof body.lowerThirdText === 'string' ? body.lowerThirdText.slice(0, 100) : '',
      speed: body.speed === 1.25 || body.speed === 1.5 ? body.speed : 1,
      sourceType: body.sourceType === 'import' ? 'import' : 'recording',
    };
    db.projects = [project, ...db.projects.filter((p) => p.id !== project.id)];
    saveDb(db);
    return res.status(201).json({ project });
  });

  app.patch('/api/projects/:id', (req, res) => {
    const user = getAuthUser(req);
    if (!user) return res.status(401).json({ error: 'Non authentifié.' });
    const db = loadDb();
    const project = db.projects.find((p) => p.id === req.params.id && p.userId === user.id);
    if (!project) return res.status(404).json({ error: 'Média introuvable.' });

    const body = req.body as Partial<StoredProject>;
    if (typeof body.title === 'string' && body.title.trim()) {
      project.title = body.title.trim().slice(0, 120);
    }
    if (body.format === '16:9' || body.format === '9:16') project.format = body.format;
    if (typeof body.trimStart === 'number') project.trimStart = body.trimStart;
    if (typeof body.trimEnd === 'number') project.trimEnd = body.trimEnd;
    if (typeof body.lowerThirdText === 'string') project.lowerThirdText = body.lowerThirdText.slice(0, 100);
    if (body.speed === 1 || body.speed === 1.25 || body.speed === 1.5) project.speed = body.speed;

    saveDb(db);
    return res.json({ project });
  });

  app.delete('/api/projects/:id', (req, res) => {
    const user = getAuthUser(req);
    if (!user) return res.status(401).json({ error: 'Non authentifié.' });
    const db = loadDb();
    db.projects = db.projects.filter((p) => !(p.id === req.params.id && p.userId === user.id));
    saveDb(db);
    return res.json({ deleted: true });
  });

  // RTMP Multi-platform configuration
  app.put('/api/rtmp', (req, res) => {
    const user = getAuthUser(req);
    if (!user) return res.status(401).json({ error: 'Non authentifié.' });
    const body = req.body as Partial<ReturnType<typeof createDefaultRtmp>>;
    const db = loadDb();
    const current = db.rtmpByUser[user.id] || createDefaultRtmp();
    const next = {
      youtube: {
        enabled: Boolean(body.youtube?.enabled),
        url: typeof body.youtube?.url === 'string' ? body.youtube.url.slice(0, 300) : current.youtube.url,
        key: typeof body.youtube?.key === 'string' ? body.youtube.key.slice(0, 300) : current.youtube.key,
      },
      facebook: {
        enabled: Boolean(body.facebook?.enabled),
        url: typeof body.facebook?.url === 'string' ? body.facebook.url.slice(0, 300) : current.facebook.url,
        key: typeof body.facebook?.key === 'string' ? body.facebook.key.slice(0, 300) : current.facebook.key,
      },
      tiktok: {
        enabled: Boolean(body.tiktok?.enabled),
        url: typeof body.tiktok?.url === 'string' ? body.tiktok.url.slice(0, 300) : current.tiktok.url,
        key: typeof body.tiktok?.key === 'string' ? body.tiktok.key.slice(0, 300) : current.tiktok.key,
      },
    };
    db.rtmpByUser[user.id] = next;
    saveDb(db);
    return res.json({ rtmp: next });
  });

  // Socket.IO Real-Time Control & WebRTC Signaling
  io.on('connection', (socket) => {
    socket.on('host:join', (payload: { roomCode?: string; userId?: string }) => {
      if (!payload?.roomCode) return;
      const room = getOrCreateRoom(payload.roomCode);
      room.hostSocketId = socket.id;
      if (payload.userId) {
        room.hostUserId = payload.userId;
      }
      socket.join(room.roomCode);
      socket.emit('room:state', {
        roomCode: room.roomCode,
        programCameraId: room.programCameraId,
        isRecording: room.isRecording,
        cameras: serializeRoomCameras(room),
      });
    });

    socket.on('cam:join', (payload: { roomCode?: string; name?: string }) => {
      if (!payload?.roomCode || !payload?.name) return;
      const room = getOrCreateRoom(payload.roomCode);
      const cleanName = payload.name.trim().slice(0, 40) || 'Caméra Mobile';

      let ghostDataUrl: string | undefined;
      if (room.hostUserId) {
        const db = loadDb();
        const preset = db.presetsByUser[room.hostUserId]?.[cleanName.toLowerCase()];
        if (preset) {
          ghostDataUrl = preset.ghostDataUrl;
        }
      }

      const cam: RoomCamera = {
        id: `mob_${socket.id}`,
        socketId: socket.id,
        name: cleanName,
        connectedAt: new Date().toISOString(),
        framingGuide: true,
        ghostDataUrl,
      };
      room.cameras.set(socket.id, cam);
      socket.join(room.roomCode);

      socket.emit('cam:joined', {
        cameraId: cam.id,
        roomCode: room.roomCode,
        programCameraId: room.programCameraId,
        isRecording: room.isRecording,
        framingGuide: cam.framingGuide,
        ghostDataUrl: cam.ghostDataUrl,
        hostSocketId: room.hostSocketId,
      });

      io.to(room.roomCode).emit('room:cameras-updated', {
        cameras: serializeRoomCameras(room),
      });
    });

    socket.on(
      'webrtc:offer',
      (payload: { targetSocketId: string; sdp: RTCSessionDescriptionInit; cameraName?: string }) => {
        if (!payload?.targetSocketId || !payload?.sdp) return;
        io.to(payload.targetSocketId).emit('webrtc:offer', {
          fromSocketId: socket.id,
          sdp: payload.sdp,
          cameraName: payload.cameraName,
        });
      },
    );

    socket.on('webrtc:answer', (payload: { targetSocketId: string; sdp: RTCSessionDescriptionInit }) => {
      if (!payload?.targetSocketId || !payload?.sdp) return;
      io.to(payload.targetSocketId).emit('webrtc:answer', {
        fromSocketId: socket.id,
        sdp: payload.sdp,
      });
    });

    socket.on(
      'webrtc:ice-candidate',
      (payload: { targetSocketId: string; candidate: RTCIceCandidateInit }) => {
        if (!payload?.targetSocketId || !payload?.candidate) return;
        io.to(payload.targetSocketId).emit('webrtc:ice-candidate', {
          fromSocketId: socket.id,
          candidate: payload.candidate,
        });
      },
    );

    socket.on('host:switch-pgm', (payload: { roomCode?: string; cameraId: string | null }) => {
      if (!payload?.roomCode) return;
      const room = getOrCreateRoom(payload.roomCode);
      if (room.hostSocketId !== socket.id) return;
      room.programCameraId = payload.cameraId;
      io.to(room.roomCode).emit('tally:update', {
        programCameraId: room.programCameraId,
        isRecording: room.isRecording,
      });
    });

    socket.on('host:recording-state', (payload: { roomCode?: string; isRecording: boolean }) => {
      if (!payload?.roomCode) return;
      const room = getOrCreateRoom(payload.roomCode);
      if (room.hostSocketId !== socket.id) return;
      room.isRecording = Boolean(payload.isRecording);
      io.to(room.roomCode).emit('tally:update', {
        programCameraId: room.programCameraId,
        isRecording: room.isRecording,
      });
    });

    socket.on(
      'host:framing-command',
      (payload: { roomCode?: string; targetSocketId: string; command: string; label: string }) => {
        if (!payload?.roomCode || !payload?.targetSocketId) return;
        const room = getOrCreateRoom(payload.roomCode);
        if (room.hostSocketId !== socket.id) return;
        io.to(payload.targetSocketId).emit('cam:framing-command', {
          command: payload.command,
          label: payload.label,
          timestamp: Date.now(),
        });
      },
    );

    socket.on(
      'host:toggle-guide',
      (payload: { roomCode?: string; targetSocketId: string; enabled: boolean }) => {
        if (!payload?.roomCode || !payload?.targetSocketId) return;
        const room = getOrCreateRoom(payload.roomCode);
        if (room.hostSocketId !== socket.id) return;
        const cam = room.cameras.get(payload.targetSocketId);
        if (cam) {
          cam.framingGuide = Boolean(payload.enabled);
        }
        io.to(payload.targetSocketId).emit('cam:guide-update', {
          enabled: Boolean(payload.enabled),
        });
      },
    );

    socket.on(
      'host:save-ghost',
      (payload: { roomCode?: string; targetSocketId?: string; cameraName: string; ghostDataUrl: string }) => {
        if (!payload?.roomCode || !payload?.cameraName || !payload?.ghostDataUrl) return;
        const room = getOrCreateRoom(payload.roomCode);
        if (room.hostSocketId !== socket.id) return;
        if (room.hostUserId) {
          const db = loadDb();
          if (!db.presetsByUser[room.hostUserId]) {
            db.presetsByUser[room.hostUserId] = {};
          }
          db.presetsByUser[room.hostUserId][payload.cameraName.trim().toLowerCase()] = {
            cameraName: payload.cameraName.trim(),
            ghostDataUrl: payload.ghostDataUrl,
            updatedAt: new Date().toISOString(),
          };
          saveDb(db);
        }
        if (payload.targetSocketId) {
          const cam = room.cameras.get(payload.targetSocketId);
          if (cam) cam.ghostDataUrl = payload.ghostDataUrl;
          io.to(payload.targetSocketId).emit('cam:ghost-update', {
            ghostDataUrl: payload.ghostDataUrl,
          });
        }
      },
    );

    socket.on('disconnect', () => {
      for (const room of rooms.values()) {
        if (room.hostSocketId === socket.id) {
          room.hostSocketId = null;
        }
        if (room.cameras.has(socket.id)) {
          room.cameras.delete(socket.id);
          io.to(room.roomCode).emit('room:cameras-updated', {
            cameras: serializeRoomCameras(room),
          });
        }
      }
    });
  });

  // Vite dev middleware or static dist serving
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`StudioLive server listening on http://localhost:${PORT}`);
  });
}

startServer();
