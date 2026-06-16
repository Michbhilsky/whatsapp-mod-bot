const { default: makeWASocket, useMultiFileAuthState, DisconnectReason, fetchLatestBaileysVersion } = require('@whiskeysockets/baileys');
const pino = require('pino');
const qrcode = require('qrcode-terminal');

// CONFIG
let BAD_WORDS = ['fuck', 'shit', 'bitch', 'asshole', 'cunt', 'bastard', 'fck']; 
let WELCOME_MSG = 'Welcome @{user}! Be nice and follow the rules 😊';
const OWNER = 'YOURNUMBER@s.whatsapp.net'; // CHANGE THIS

async function startBot() {
  const { state, saveCreds } = await useMultiFileAuthState('auth_info');
  const { version } = await fetchLatestBaileysVersion();

  const sock = makeWASocket({
    logger: pino({ level: 'silent' }),
    printQRInTerminal: true,
    auth: state,
    version,
  });

  sock.ev.on('connection.update', (update) => {
    const { connection, lastDisconnect, qr } = update;
    if (qr) {
      qrcode.generate(qr, { small: true });
    }
    if (connection === 'close') {
      const statusCode = lastDisconnect?.error?.output?.statusCode;
      if (statusCode !== DisconnectReason.loggedOut) startBot();
    } else if (connection === 'open') {
      console.log('Bot is live! 🚀');
    }
  });

  sock.ev.on('creds.update', saveCreds);

  sock.ev.on('messages.upsert', async (m) => {
    const msg = m.messages[0];
    if (!msg.message) return;
    const from = msg.key.remoteJid;
    if (!from.endsWith('@g.us')) return;

    const body = (msg.message.conversation || msg.message.extendedTextMessage?.text || '').toLowerCase();
    const sender = msg.key.participant || msg.key.remoteJid;

    const isAdmin = await isGroupAdmin(sock, from, sender);

    // Links
    if (!isAdmin && /https?:\/\//.test(body)) {
      await sock.sendMessage(from, { delete: msg.key });
      return;
    }

    // Bad words
    if (BAD_WORDS.some(word => body.includes(word))) {
      await sock.sendMessage(from, { delete: msg.key });
      return;
    }

    // Commands
    if (body.startsWith('.')) {
      if (!isAdmin) return;
      const [cmd, ...args] = body.slice(1).trim().split(' ');

      if (cmd === 'setwelcome') {
        WELCOME_MSG = args.join(' ');
        await sock.sendMessage(from, { text: '✅ Welcome message updated!' });
      }
      if (cmd === 'tagall') {
        await mentionAll(sock, from);
      }
      // TODO: .kick, .promote, .mute
    }
  });

  sock.ev.on('group-participants.update', async (update) => {
    if (update.action === 'add') {
      const group = update.id;
      for (const user of update.participants) {
        const msg = WELCOME_MSG.replace('{user}', `@${user.split('@')[0]}`);
        await sock.sendMessage(group, { text: msg, mentions: [user] });
      }
    }
  });
}

async function isGroupAdmin(sock, groupId, userId) {
  try {
    const metadata = await sock.groupMetadata(groupId);
    return metadata.participants.some(p => p.id === userId && ['admin', 'superadmin'].includes(p.admin));
  } catch {
    return false;
  }
}

async function mentionAll(sock, groupId) {
  try {
    const metadata = await sock.groupMetadata(groupId);
    const mentions = metadata.participants.map(p => p.id);
    await sock.sendMessage(groupId, { text: '📢 Tag All - Group Call!', mentions });
  } catch (e) {}
}

startBot().catch(e => console.error(e));
