import 'dotenv/config';
import express from 'express';
import http from 'http';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import { WebSocketServer, WebSocket } from 'ws';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

type TopicId = 'all' | 'chat' | 'tech' | 'music' | 'language' | 'gaming';
const ALLOWED_TOPICS = new Set<TopicId>(['all', 'chat', 'tech', 'music', 'language', 'gaming']);

interface ClientRecord {
  id: string;
  ws: WebSocket | null;
  sseRes: express.Response | null;
  isAlive: boolean;
  displayName: string;
  topic: TopicId;
  status: 'idle' | 'searching' | 'in-call';
  roomId: string | null;
  lastPartnerId: string | null;
  lastMatchEndedAt: number;
  blockedIds: Set<string>;
}

interface RoomRecord {
  id: string;
  peerA: string;
  peerB: string;
  createdAt: number;
}

function sanitizeDisplayName(raw: unknown, fallbackId: string): string {
  if (typeof raw !== 'string') {
    return `Người dùng ${fallbackId.slice(0, 4).toUpperCase()}`;
  }
  const cleaned = raw.replace(/[\u0000-\u001F\u007F<>]/g, '').trim().slice(0, 28);
  return cleaned || `Người dùng ${fallbackId.slice(0, 4).toUpperCase()}`;
}

function sanitizeTopic(raw: unknown): TopicId {
  if (typeof raw === 'string' && ALLOWED_TOPICS.has(raw as TopicId)) {
    return raw as TopicId;
  }
  return 'all';
}

function topicsCompatible(a: TopicId, b: TopicId): boolean {
  return a === 'all' || b === 'all' || a === b;
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '256kb' }));

  const port = Number(process.env.PORT || 3000);
  const isProd = process.env.NODE_ENV === 'production';

  const clients = new Map<string, ClientRecord>();
  const waitingQueue: string[] = [];
  const activeRooms = new Map<string, RoomRecord>();

  function isClientOpen(client: ClientRecord): boolean {
    if (client.ws && client.ws.readyState === WebSocket.OPEN) return true;
    if (client.sseRes && !client.sseRes.writableEnded) return true;
    return false;
  }

  function sendToClient(client: ClientRecord, data: unknown) {
    const payload = typeof data === 'string' ? data : JSON.stringify(data);
    try {
      if (client.ws && client.ws.readyState === WebSocket.OPEN) {
        client.ws.send(payload);
      } else if (client.sseRes && !client.sseRes.writableEnded) {
        client.sseRes.write(`data: ${payload}\n\n`);
      }
    } catch {
      // Ignore write errors on closing sockets/streams
    }
  }

  function getStats() {
    return {
      onlineCount: clients.size,
      searchingCount: waitingQueue.length,
      inCallCount: activeRooms.size * 2,
    };
  }

  let statsTimer: NodeJS.Timeout | null = null;
  function broadcastStats() {
    if (statsTimer) return;
    statsTimer = setTimeout(() => {
      statsTimer = null;
      const stats = getStats();
      const payload = JSON.stringify({ type: 'stats', ...stats });
      for (const client of clients.values()) {
        if (isClientOpen(client)) {
          sendToClient(client, payload);
        }
      }
    }, 120);
  }

  function removeFromQueue(clientId: string) {
    const idx = waitingQueue.indexOf(clientId);
    if (idx !== -1) {
      waitingQueue.splice(idx, 1);
    }
  }

  function getPartner(room: RoomRecord, clientId: string): ClientRecord | undefined {
    const partnerId = room.peerA === clientId ? room.peerB : room.peerA;
    return clients.get(partnerId);
  }

  function endRoom(
    clientId: string,
    reason: 'next' | 'hangup' | 'disconnected'
  ) {
    const client = clients.get(clientId);
    if (!client || !client.roomId) return;

    const roomId = client.roomId;
    const room = activeRooms.get(roomId);
    client.roomId = null;
    client.status = 'idle';
    client.lastMatchEndedAt = Date.now();

    if (!room) return;
    activeRooms.delete(roomId);

    const partner = getPartner(room, clientId);
    if (partner) {
      partner.roomId = null;
      partner.status = 'idle';
      partner.lastMatchEndedAt = Date.now();
      sendToClient(partner, {
        type: 'partner-left',
        roomId,
        reason,
      });
    }
    broadcastStats();
  }

  function cleanupClient(clientId: string) {
    removeFromQueue(clientId);
    endRoom(clientId, 'disconnected');
    clients.delete(clientId);
    broadcastStats();
  }

  const REMATCH_COOLDOWN_MS = 2200;

  function tryMatchClient(clientId: string) {
    const client = clients.get(clientId);
    if (!client || client.status !== 'searching' || !isClientOpen(client)) {
      return;
    }

    let freshIndex = -1;
    let rematchIndex = -1;
    const now = Date.now();

    for (let i = 0; i < waitingQueue.length; i++) {
      const candidateId = waitingQueue[i];
      if (candidateId === clientId) continue;

      const candidate = clients.get(candidateId);
      if (
        !candidate ||
        candidate.status !== 'searching' ||
        !isClientOpen(candidate)
      ) {
        continue;
      }

      if (client.blockedIds.has(candidate.id) || candidate.blockedIds.has(client.id)) {
        continue;
      }

      if (!topicsCompatible(client.topic, candidate.topic)) {
        continue;
      }

      const isRecentPair =
        client.lastPartnerId === candidate.id || candidate.lastPartnerId === client.id;

      if (!isRecentPair) {
        freshIndex = i;
        break;
      } else if (
        rematchIndex === -1 &&
        now - client.lastMatchEndedAt >= REMATCH_COOLDOWN_MS &&
        now - candidate.lastMatchEndedAt >= REMATCH_COOLDOWN_MS
      ) {
        rematchIndex = i;
      }
    }

    const chosenIndex = freshIndex !== -1 ? freshIndex : rematchIndex;

    if (chosenIndex === -1) {
      const hasCoolingPartner = waitingQueue.some((id) => {
        if (id === clientId) return false;
        const c = clients.get(id);
        return (
          c &&
          c.status === 'searching' &&
          !client.blockedIds.has(c.id) &&
          !c.blockedIds.has(client.id) &&
          topicsCompatible(client.topic, c.topic)
        );
      });

      if (hasCoolingPartner) {
        setTimeout(() => {
          tryMatchClient(clientId);
        }, REMATCH_COOLDOWN_MS);
      }
      return;
    }

    const partnerId = waitingQueue[chosenIndex];
    const partner = clients.get(partnerId);
    if (!partner) return;

    removeFromQueue(client.id);
    removeFromQueue(partner.id);

    const roomId = crypto.randomUUID();
    client.status = 'in-call';
    client.roomId = roomId;
    client.lastPartnerId = partner.id;

    partner.status = 'in-call';
    partner.roomId = roomId;
    partner.lastPartnerId = client.id;

    activeRooms.set(roomId, {
      id: roomId,
      peerA: client.id,
      peerB: partner.id,
      createdAt: Date.now(),
    });

    sendToClient(client, {
      type: 'matched',
      roomId,
      initiator: true,
      partner: {
        id: partner.id,
        displayName: partner.displayName,
        topic: partner.topic,
      },
    });

    sendToClient(partner, {
      type: 'matched',
      roomId,
      initiator: false,
      partner: {
        id: client.id,
        displayName: client.displayName,
        topic: client.topic,
      },
    });

    broadcastStats();
  }

  function joinQueue(clientId: string, displayName?: unknown, topic?: unknown) {
    const client = clients.get(clientId);
    if (!client) return;

    if (client.roomId) {
      endRoom(clientId, 'next');
    }
    removeFromQueue(clientId);

    if (displayName !== undefined) {
      client.displayName = sanitizeDisplayName(displayName, client.id);
    }
    if (topic !== undefined) {
      client.topic = sanitizeTopic(topic);
    }

    client.status = 'searching';
    waitingQueue.push(client.id);
    sendToClient(client, { type: 'queued', topic: client.topic });
    broadcastStats();
    tryMatchClient(client.id);
  }

  function handleClientMessage(clientId: string, msg: Record<string, unknown>) {
    const client = clients.get(clientId);
    if (!client || !msg || typeof msg.type !== 'string') return;
    client.isAlive = true;

    switch (msg.type) {
      case 'join-queue': {
        joinQueue(clientId, msg.displayName, msg.topic);
        break;
      }
      case 'leave-queue':
      case 'hangup': {
        removeFromQueue(clientId);
        endRoom(clientId, 'hangup');
        client.status = 'idle';
        broadcastStats();
        break;
      }
      case 'next': {
        joinQueue(clientId, msg.displayName, msg.topic);
        break;
      }
      case 'block-and-next': {
        if (client.roomId) {
          const room = activeRooms.get(client.roomId);
          if (room) {
            const partner = getPartner(room, clientId);
            if (partner) {
              client.blockedIds.add(partner.id);
            }
          }
        }
        joinQueue(clientId, msg.displayName, msg.topic);
        break;
      }
      case 'signal:offer':
      case 'signal:answer':
      case 'signal:ice-candidate': {
        if (
          typeof msg.roomId !== 'string' ||
          client.roomId !== msg.roomId ||
          !msg.payload ||
          typeof msg.payload !== 'object'
        ) {
          return;
        }
        const room = activeRooms.get(msg.roomId);
        if (!room) return;
        const partner = getPartner(room, clientId);
        if (!partner) return;

        sendToClient(partner, {
          type: msg.type,
          roomId: msg.roomId,
          payload: msg.payload,
        });
        break;
      }
      case 'media:state': {
        if (
          typeof msg.roomId !== 'string' ||
          client.roomId !== msg.roomId ||
          typeof msg.micEnabled !== 'boolean' ||
          typeof msg.cameraEnabled !== 'boolean'
        ) {
          return;
        }
        const room = activeRooms.get(msg.roomId);
        if (!room) return;
        const partner = getPartner(room, clientId);
        if (!partner) return;

        sendToClient(partner, {
          type: 'media:state',
          roomId: msg.roomId,
          micEnabled: msg.micEnabled,
          cameraEnabled: msg.cameraEnabled,
        });
        break;
      }
      case 'chat:message': {
        if (typeof msg.roomId !== 'string' || client.roomId !== msg.roomId) {
          return;
        }
        if (typeof msg.text !== 'string') return;
        const text = msg.text.replace(/[\u0000-\u0008\u000B-\u001F\u007F]/g, '').trim();
        if (!text || text.length > 500) return;

        const room = activeRooms.get(msg.roomId);
        if (!room) return;

        const chatPayload = {
          type: 'chat:message',
          message: {
            id: crypto.randomUUID(),
            roomId: msg.roomId,
            senderId: client.id,
            senderName: client.displayName,
            text,
            timestamp: Date.now(),
          },
        };

        sendToClient(client, chatPayload);
        const partner = getPartner(room, clientId);
        if (partner) {
          sendToClient(partner, chatPayload);
        }
        break;
      }
      default:
        break;
    }
  }

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, ...getStats() });
  });

  app.get('/api/ice-servers', (_req, res) => {
    const iceServers: Array<{ urls: string | string[]; username?: string; credential?: string }> = [
      { urls: 'stun:stun.l.google.com:19302' },
      { urls: 'stun:stun1.l.google.com:19302' },
      { urls: 'stun:stun.cloudflare.com:3478' },
    ];

    const turnUrlsRaw = process.env.TURN_URLS?.trim();
    if (turnUrlsRaw) {
      const urls = turnUrlsRaw
        .split(',')
        .map((u) => u.trim())
        .filter(Boolean);
      if (urls.length > 0) {
        iceServers.push({
          urls,
          ...(process.env.TURN_USERNAME ? { username: process.env.TURN_USERNAME } : {}),
          ...(process.env.TURN_CREDENTIAL ? { credential: process.env.TURN_CREDENTIAL } : {}),
        });
      }
    }

    res.json({ iceServers });
  });

  // HTTP SSE fallback channel when WebSocket upgrade is blocked by proxy/firewall
  app.get('/api/events', (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    if (typeof res.flushHeaders === 'function') {
      res.flushHeaders();
    }

    const clientId = crypto.randomUUID();
    const client: ClientRecord = {
      id: clientId,
      ws: null,
      sseRes: res,
      isAlive: true,
      displayName: `Người dùng ${clientId.slice(0, 4).toUpperCase()}`,
      topic: 'all',
      status: 'idle',
      roomId: null,
      lastPartnerId: null,
      lastMatchEndedAt: 0,
      blockedIds: new Set<string>(),
    };

    clients.set(clientId, client);

    sendToClient(client, {
      type: 'welcome',
      clientId,
      stats: getStats(),
    });
    broadcastStats();

    req.on('close', () => {
      if (clients.get(clientId)?.sseRes === res) {
        cleanupClient(clientId);
      }
    });
  });

  app.post('/api/action', (req, res) => {
    const body = req.body as Record<string, unknown> | undefined;
    if (!body || typeof body.clientId !== 'string') {
      res.status(400).json({ ok: false, error: 'Missing clientId' });
      return;
    }

    const client = clients.get(body.clientId);
    if (!client) {
      res.status(404).json({ ok: false, error: 'Session expired' });
      return;
    }

    handleClientMessage(body.clientId, body);
    res.json({ ok: true });
  });

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const server = http.createServer(app);
  const wss = new WebSocketServer({
    server,
    path: '/ws',
    maxPayload: 256 * 1024,
    perMessageDeflate: false,
  });

  wss.on('connection', (ws) => {
    const clientId = crypto.randomUUID();
    const client: ClientRecord = {
      id: clientId,
      ws,
      sseRes: null,
      isAlive: true,
      displayName: `Người dùng ${clientId.slice(0, 4).toUpperCase()}`,
      topic: 'all',
      status: 'idle',
      roomId: null,
      lastPartnerId: null,
      lastMatchEndedAt: 0,
      blockedIds: new Set<string>(),
    };

    clients.set(clientId, client);

    sendToClient(client, {
      type: 'welcome',
      clientId,
      stats: getStats(),
    });
    broadcastStats();

    ws.on('pong', () => {
      client.isAlive = true;
    });

    ws.on('message', (rawData) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(rawData.toString()) as Record<string, unknown>;
      } catch {
        sendToClient(client, { type: 'error', message: 'Dữ liệu không hợp lệ.' });
        return;
      }

      handleClientMessage(clientId, msg);
    });

    ws.on('close', () => {
      if (clients.get(clientId)?.ws === ws) {
        cleanupClient(clientId);
      }
    });
  });

  const heartbeatInterval = setInterval(() => {
    for (const [id, client] of clients.entries()) {
      if (client.ws) {
        if (!client.isAlive) {
          client.ws.terminate();
          cleanupClient(id);
          continue;
        }
        client.isAlive = false;
        if (client.ws.readyState === WebSocket.OPEN) {
          client.ws.ping();
        }
      } else if (client.sseRes) {
        if (client.sseRes.writableEnded) {
          cleanupClient(id);
          continue;
        }
        try {
          client.sseRes.write(': ping\n\n');
        } catch {
          cleanupClient(id);
        }
      }
    }
  }, 15000);

  wss.on('close', () => {
    clearInterval(heartbeatInterval);
  });

  server.listen(port, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
