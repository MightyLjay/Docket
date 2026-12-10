// @ts-check
/**
 * Linking two devices directly, with no server in between.
 *
 * WebRTC can open a data channel between two browsers, but each side first
 * needs a short description of the other (its keys and network address).
 * Normally a server passes those along. Here a person does: one device shows
 * a QR code (or a code to copy), the other scans it and shows its reply, and
 * the first scans that. No STUN or TURN server is used either, so the two
 * devices must be able to reach each other directly, such as on one Wi-Fi.
 *
 * Once linked, each side sends the operations the other lacks, both merge
 * them (see history.js) and every later change is sent as it is saved.
 */
import { pack, unpack } from './share.js';
import { rootOf } from './history.js';
import { encodeQR, qrToSvg } from './qr.js';
import { h, icon } from './view.js';
import { openDialog, closeDialog, setDialogContent, setDialogButtons, dialogOpen } from './dialog.js';

/** @typedef {import('./history.js').Op} Op */
/** @typedef {'idle' | 'offering' | 'answering' | 'connecting' | 'open' | 'closed' | 'failed'} LinkState */

const PREFIX = 'DK1';
const PIECE = 16000;
/** Above this much unsent data, sending waits for the channel to drain. */
const BUFFER_HIGH = 4 * 1024 * 1024;
const GATHER_MS = 4000;
const CONNECT_MS = 45000;

/**
 * Shrinks a session description to what the other side needs to rebuild it.
 * @param {RTCSessionDescriptionInit} description
 */
export function compactDescription(description) {
  const sdp = description.sdp || '';
  const line = (/** @type {string} */ name) => (new RegExp(`^a=${name}:(.*)$`, 'm').exec(sdp) || [])[1]?.trim() || '';
  const fingerprint = line('fingerprint');
  const candidates = [...sdp.matchAll(/^a=candidate:(.+)$/gm)]
    .map((m) => m[1].trim())
    .filter((c) => / udp /i.test(c))
    .map((c) => c.replace(/ generation \d+.*$/, ''));
  return {
    t: description.type === 'offer' ? 'o' : 'a',
    u: line('ice-ufrag'),
    p: line('ice-pwd'),
    f: fingerprint,
    s: line('setup'),
    c: candidates,
  };
}

/**
 * Rebuilds a session description from its compact form.
 * @param {{ t: string, u: string, p: string, f: string, s: string, c: string[] }} c
 * @returns {RTCSessionDescriptionInit}
 */
export function expandDescription(c) {
  if (!c || !c.u || !c.p || !/^sha-256 [0-9A-F:]+$/i.test(c.f) || !Array.isArray(c.c)) throw new Error('That code is not from Docket, or it is incomplete.');
  const type = c.t === 'o' ? 'offer' : 'answer';
  const setup = type === 'offer' ? 'actpass' : (c.s === 'passive' ? 'passive' : 'active');
  const lines = [
    'v=0',
    `o=- ${Date.now()} 2 IN IP4 127.0.0.1`,
    's=-',
    't=0 0',
    'a=group:BUNDLE 0',
    'a=msid-semantic: WMS',
    'm=application 9 UDP/DTLS/SCTP webrtc-datachannel',
    'c=IN IP4 0.0.0.0',
    `a=ice-ufrag:${c.u}`,
    `a=ice-pwd:${c.p}`,
    'a=ice-options:trickle',
    `a=fingerprint:${c.f}`,
    `a=setup:${setup}`,
    'a=mid:0',
    'a=sctp-port:5000',
    'a=max-message-size:262144',
    ...c.c.map((candidate) => `a=candidate:${candidate}`),
    'a=end-of-candidates',
  ];
  return { type, sdp: `${lines.join('\r\n')}\r\n` };
}

/** @param {RTCSessionDescriptionInit} description */
export async function encodeSignal(description) {
  return PREFIX + await pack(JSON.stringify(compactDescription(description)));
}

/** @param {string} text a code, or a link with #link= in it */
export async function decodeSignal(text) {
  const raw = String(text).trim();
  const fromLink = /#link=([A-Za-z0-9_-]+)/.exec(raw);
  const code = fromLink ? fromLink[1] : raw.replace(/\s+/g, '');
  if (!code.startsWith(PREFIX)) throw new Error('That code is not from Docket.');
  let parsed;
  try {
    parsed = JSON.parse(await unpack(code.slice(PREFIX.length)));
  } catch {
    throw new Error('That code is incomplete. Copy all of it and try again.');
  }
  return expandDescription(parsed);
}

/**
 * @param {{
 *   identity: () => Promise<{ device: string }>,
 *   getOps: () => Promise<Op[]>,
 *   onOps: (ops: Op[], from: string, role: 'host' | 'join', root: string) => Promise<void>,
 *   onState: () => void,
 *   pageUrl: () => string,
 * }} options
 */
export function createLink({ identity, getOps, onOps, onState, pageUrl }) {
  /** @type {RTCPeerConnection | null} */
  let pc = null;
  /** @type {RTCDataChannel | null} */
  let channel = null;
  /** @type {LinkState} */
  let state = 'idle';
  let peer = '';
  /** @type {'host' | 'join'} */
  let role = 'host';
  let error = '';
  let connectTimer = 0;
  /** Ids the other device is known to hold. @type {Set<string>} */
  const known = new Set();
  /** Pieces of messages still arriving, by message id. @type {Map<string, string[]>} */
  let pieces = new Map();
  let messageId = 0;
  /** @type {Op[]} */
  let inbox = [];
  let flushing = false;
  let again = false;
  /** Whether the dialog on screen is this link's own, so it may be moved along. */
  let flowShowing = false;
  let lastSync = 0;

  const supported = typeof RTCPeerConnection === 'function';

  /** @param {LinkState} next @param {string} [message] */
  function setState(next, message = '') {
    state = next;
    error = message;
    onState();
  }

  function reset() {
    clearTimeout(connectTimer);
    channel?.close();
    pc?.close();
    channel = null;
    pc = null;
    known.clear();
    pieces = new Map();
    inbox = [];
  }

  function newConnection() {
    reset();
    const connection = new RTCPeerConnection({ iceServers: [] });
    connection.addEventListener('connectionstatechange', () => {
      if (connection !== pc) return;
      if (connection.connectionState === 'failed') setState('failed', 'The connection failed. Both devices need to be on the same network, with Docket open.');
      if (connection.connectionState === 'disconnected' || connection.connectionState === 'closed') {
        if (state === 'open') setState('closed', 'The other device went away.');
      }
      // A short drop (a phone switching networks) can recover by itself.
      // Then send everything again, in case some of it was lost meanwhile.
      if (connection.connectionState === 'connected' && state === 'closed' && channel?.readyState === 'open') {
        known.clear();
        setState('open');
        flush();
      }
    });
    pc = connection;
    return connection;
  }

  /** @param {RTCPeerConnection} connection */
  function gathered(connection) {
    return new Promise((resolve) => {
      if (connection.iceGatheringState === 'complete') {
        resolve(undefined);
        return;
      }
      const timer = setTimeout(resolve, GATHER_MS);
      connection.addEventListener('icegatheringstatechange', () => {
        if (connection.iceGatheringState === 'complete') {
          clearTimeout(timer);
          resolve(undefined);
        }
      });
    });
  }

  /** @param {RTCDataChannel} dc */
  function useChannel(dc) {
    channel = dc;
    dc.addEventListener('open', async () => {
      clearTimeout(connectTimer);
      const { device } = await identity();
      setState('open');
      send({ t: 'hello', device });
      flush();
    });
    dc.addEventListener('message', (event) => receive(String(event.data)));
    dc.addEventListener('close', () => {
      if (channel === dc && state === 'open') setState('closed', 'The link was closed.');
    });
  }

  /** Starts as the device that shows the first code. */
  async function host() {
    role = 'host';
    const connection = newConnection();
    useChannel(connection.createDataChannel('docket', { ordered: true }));
    await connection.setLocalDescription(await connection.createOffer());
    await gathered(connection);
    setState('offering');
    return encodeSignal(/** @type {RTCSessionDescriptionInit} */ (connection.localDescription));
  }

  /** The host reads the other device's reply. @param {string} text */
  async function accept(text) {
    if (!pc) throw new Error('Start again: the first code has expired.');
    const answer = await decodeSignal(text);
    if (answer.type !== 'answer') throw new Error('That is a first code. Use the reply shown on the other device.');
    await pc.setRemoteDescription(answer);
    waitForOpen();
  }

  /** Starts as the device that reads the first code, and returns the reply. @param {string} text */
  async function join(text) {
    role = 'join';
    const offer = await decodeSignal(text);
    if (offer.type !== 'offer') throw new Error('That is a reply code. Enter it on the device that showed the first code.');
    const connection = newConnection();
    connection.addEventListener('datachannel', (event) => useChannel(event.channel));
    await connection.setRemoteDescription(offer);
    await connection.setLocalDescription(await connection.createAnswer());
    await gathered(connection);
    setState('answering');
    waitForOpen();
    return encodeSignal(/** @type {RTCSessionDescriptionInit} */ (connection.localDescription));
  }

  function waitForOpen() {
    if (state !== 'open') setState('connecting');
    clearTimeout(connectTimer);
    connectTimer = window.setTimeout(() => {
      if (state !== 'open') setState('failed', 'The devices could not reach each other. Both need to be on the same network, with Docket open.');
    }, CONNECT_MS);
  }

  function disconnect() {
    reset();
    setState('idle');
  }

  /* ---------- Messages ---------- */

  /**
   * Large messages are split into pieces under every browser's size limit,
   * each marked with its message's id, and sending waits whenever the channel
   * has a lot queued. Returns whether every piece was handed to the channel.
   * @param {any} message
   */
  async function send(message) {
    const dc = channel;
    if (!dc || dc.readyState !== 'open') return false;
    const text = JSON.stringify(message);
    const id = `${++messageId}`;
    try {
      for (let i = 0; i < text.length; i += PIECE) {
        if (dc.bufferedAmount > BUFFER_HIGH) await drained(dc);
        if (dc.readyState !== 'open') return false;
        dc.send(JSON.stringify({ m: id, more: i + PIECE < text.length, data: text.slice(i, i + PIECE) }));
      }
      return true;
    } catch {
      return false;
    }
  }

  /** @param {RTCDataChannel} dc */
  function drained(dc) {
    return new Promise((resolve) => {
      dc.bufferedAmountLowThreshold = BUFFER_HIGH / 4;
      const done = () => {
        dc.removeEventListener('bufferedamountlow', done);
        dc.removeEventListener('close', done);
        resolve(undefined);
      };
      dc.addEventListener('bufferedamountlow', done);
      dc.addEventListener('close', done);
    });
  }

  /** @param {string} raw */
  async function receive(raw) {
    let piece;
    try {
      piece = JSON.parse(raw);
    } catch {
      return;
    }
    if (!piece || typeof piece !== 'object') return;
    const id = String(piece.m ?? '');
    const parts = pieces.get(id) || [];
    parts.push(String(piece.data || ''));
    if (piece.more) {
      pieces.set(id, parts);
      return;
    }
    pieces.delete(id);
    let message;
    try {
      message = JSON.parse(parts.join(''));
    } catch {
      message = null;
    }
    if (!message) return;
    if (message.t === 'hello') {
      peer = String(message.device || '').slice(0, 16);
      onState();
    } else if (message.t === 'ops' && Array.isArray(message.ops)) {
      for (const op of message.ops) if (op && typeof op.id === 'string') known.add(op.id);
      inbox.push(...message.ops);
      if (!message.final) return;
      const batch = inbox;
      inbox = [];
      lastSync = Date.now();
      await onOps(batch, peer || 'the other device', role, typeof message.root === 'string' ? message.root : '');
      onState();
    }
  }

  /** Sends whatever the other device has not got yet. */
  async function flush() {
    if (state !== 'open') return;
    if (flushing) {
      again = true;
      return;
    }
    flushing = true;
    try {
      const all = await getOps();
      const ops = all.filter((op) => !known.has(op.id));
      // Every message names the history it belongs to, so a device whose
      // board started elsewhere never mixes these into its own.
      if (ops.length || !lastSync) {
        const sent = await send({ t: 'ops', ops, root: rootOf(all), final: true });
        // Marked as known only once they are really on their way.
        if (sent) for (const op of ops) known.add(op.id);
      }
    } finally {
      flushing = false;
      if (again) {
        again = false;
        flush();
      }
    }
  }

  /* ---------- The linking dialog ---------- */

  /** @param {string} [code] a first code from a scanned link */
  async function openFlow(code = '') {
    if (!supported) {
      await openDialog({ heading: 'Link a device', content: [h('p', {}, 'This browser cannot make direct connections (it has no WebRTC). Use a sync file instead.')], buttons: [{ label: 'Close', value: 'cancel' }] });
      return;
    }
    if (state === 'open') {
      const choice = await openDialog({
        heading: 'Linked',
        content: [h('p', {}, `This device is linked to ${peer || 'another device'}. Changes on either one appear on the other while both stay open.`)],
        buttons: [{ label: 'Unlink', value: 'unlink' }, { label: 'Done', value: 'ok', primary: true }],
      });
      if (choice === 'unlink') disconnect();
      return;
    }
    if (code) {
      joinFlow(code);
      return;
    }
    const choice = await openDialog({
      heading: 'Link a device',
      content: [
        h('p', {}, 'Once linked, a change on either device shows on the other straight away. Open Docket on both, then:'),
        // The whole handshake, before choosing a side, so each device knows its part.
        h('ol', { class: 'steps' },
          h('li', {}, 'On this device, choose Show a code.'),
          h('li', {}, 'On the other, choose Enter a code and scan it or paste it. That device shows a reply.'),
          h('li', {}, 'Scan or paste the reply back here, and choose Connect.'),
        ),
        h('p', { class: 'hood__note' }, 'Nothing goes through a server, so both devices need to be on the same network. Codes work once. Away from it, use Save sync file instead.'),
      ],
      buttons: [{ label: 'Enter a code from the other device', value: 'join' }, { label: 'Show a code', value: 'host', primary: true }],
    });
    if (choice === 'host') hostFlow();
    else if (choice === 'join') joinFlow('');
  }

  async function hostFlow() {
    const waiting = openDialog({ heading: 'Show a code', content: [h('p', { class: 'ai-busy' }, 'Preparing a code')] });
    flowShowing = true;
    waiting.then(() => { flowShowing = false; });
    let offer;
    try {
      offer = await host();
    } catch (e) {
      setDialogContent([h('p', { class: 'ai-error' }, `Could not prepare a code: ${message(e)}`)]);
      return;
    }
    const link = `${pageUrl()}#link=${offer}`;
    const reply = /** @type {HTMLTextAreaElement} */ (h('textarea', { class: 'code-box', id: 'link-reply', rows: '3', spellcheck: 'false', placeholder: 'Paste the reply code here' }));
    const status = h('p', { class: 'editor__error', role: 'alert', hidden: true });
    setDialogContent([
      h('ol', { class: 'steps' },
        h('li', {}, 'On the other device, choose Enter a code and scan this with the camera, or copy the code across.'),
        h('li', {}, 'It shows a reply. Scan it, or paste it below.'),
        h('li', {}, 'Choose Connect.'),
      ),
      qrFigure(link, 'Code for the other device'),
      copyRow(link, 'Copy code'),
      h('label', { class: 'editor__label', for: 'link-reply' }, 'Reply from the other device'),
      reply,
      scanButton((text) => {
        reply.value = text;
        connect();
      }),
      status,
    ]);
    setDialogButtons([{ label: 'Cancel', value: 'cancel' }, { label: 'Connect', value: 'connect', primary: true }]);

    const form = /** @type {HTMLFormElement} */ (document.querySelector('#dialog form'));
    /** @param {SubmitEvent} event */
    const onSubmit = (event) => {
      const submitter = /** @type {HTMLButtonElement | null} */ (event.submitter);
      if (submitter?.value !== 'connect') return;
      event.preventDefault();
      connect();
    };
    form.addEventListener('submit', onSubmit);
    async function connect() {
      status.hidden = true;
      try {
        await accept(reply.value);
        showConnecting();
      } catch (e) {
        status.textContent = message(e);
        status.hidden = false;
      }
    }
    const result = await waiting;
    form.removeEventListener('submit', onSubmit);
    if (result === 'cancel' && state !== 'open' && state !== 'connecting') disconnect();
  }

  /** @param {string} code */
  async function joinFlow(code) {
    const input = /** @type {HTMLTextAreaElement} */ (h('textarea', { class: 'code-box', id: 'link-offer', rows: '3', spellcheck: 'false', placeholder: 'Paste the code from the other device' }));
    input.value = code;
    const status = h('p', { class: 'editor__error', role: 'alert', hidden: true });
    const waiting = openDialog({
      heading: 'Enter a code',
      content: [
        h('p', {}, 'Scan or paste the code the other device shows. This device then shows a reply to take back to it.'),
        h('label', { class: 'editor__label', for: 'link-offer' }, 'Code from the other device'),
        input,
        scanButton((text) => {
          input.value = text;
          makeReply();
        }),
        status,
      ],
      buttons: [{ label: 'Cancel', value: 'cancel' }, { label: 'Show my reply', value: 'reply', primary: true }],
      onOpen: () => input.focus(),
    });
    flowShowing = true;
    waiting.then(() => { flowShowing = false; });
    const form = /** @type {HTMLFormElement} */ (document.querySelector('#dialog form'));
    /** @param {SubmitEvent} event */
    const onSubmit = (event) => {
      const submitter = /** @type {HTMLButtonElement | null} */ (event.submitter);
      if (submitter?.value !== 'reply') return;
      event.preventDefault();
      makeReply();
    };
    form.addEventListener('submit', onSubmit);
    async function makeReply() {
      status.hidden = true;
      let answer;
      try {
        answer = await join(input.value);
      } catch (e) {
        status.textContent = message(e);
        status.hidden = false;
        return;
      }
      setDialogContent([
        h('p', {}, 'On the first device, scan this reply or paste the code. This device connects as soon as it does.'),
        qrFigure(answer, 'Reply for the first device'),
        copyRow(answer, 'Copy reply'),
        h('p', { class: 'ai-busy', role: 'status' }, 'Waiting for the first device'),
      ]);
      setDialogButtons([{ label: 'Cancel', value: 'cancel' }]);
    }
    if (code) makeReply();
    const result = await waiting;
    form.removeEventListener('submit', onSubmit);
    if (result === 'cancel' && state !== 'open') disconnect();
  }

  function showConnecting() {
    setDialogContent([h('p', { class: 'ai-busy', role: 'status' }, 'Connecting')]);
    setDialogButtons([{ label: 'Cancel', value: 'cancel' }]);
  }

  /** Called by the owner when the state changes, to move the dialog along. */
  function updateDialog() {
    // Another dialog (such as a question about a different board) may have
    // taken the screen; that one is never rewritten.
    if (!flowShowing || !dialogOpen()) return;
    if (state === 'open' && (role === 'host' || role === 'join')) {
      setDialogContent([h('p', { role: 'status' }, `Linked to ${peer || 'the other device'}. Changes on either one now appear on the other while both stay open.`)]);
      setDialogButtons([{ label: 'Done', value: 'ok', primary: true }]);
    } else if (state === 'failed') {
      setDialogContent([h('p', { class: 'ai-error', role: 'alert' }, error)]);
      setDialogButtons([{ label: 'Close', value: 'cancel' }]);
    }
  }

  return {
    supported,
    openFlow,
    flush,
    disconnect,
    updateDialog,
    close: () => closeDialog(),
    state: () => ({ state, peer, error, lastSync }),
    // For tests and the curious: the raw steps without the dialog.
    host,
    accept,
    join,
  };
}

/** @param {string} text @param {string} label */
function qrFigure(text, label) {
  const figure = h('div', { class: 'qr' });
  try {
    // An SVG string we built ourselves from booleans; it holds no visitor text.
    figure.innerHTML = qrToSvg(encodeQR(text, { ecc: 'L' }), { label });
  } catch {
    figure.textContent = 'This code is too long for a QR code. Copy it instead.';
  }
  return figure;
}

/** @param {string} text @param {string} label */
function copyRow(text, label) {
  const button = h('button', { type: 'button', class: 'button button--quiet' }, icon('copy'), label);
  const done = h('span', { class: 'hood__note', role: 'status' });
  button.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(text);
      done.textContent = 'Copied.';
    } catch {
      done.textContent = 'Could not copy. Select the code and copy it by hand.';
    }
  });
  const field = /** @type {HTMLTextAreaElement} */ (h('textarea', { class: 'code-box', readonly: true, rows: '2', 'aria-label': 'The code as text' }));
  field.value = text;
  return h('div', { class: 'dialog__body' }, field, h('div', { class: 'hood__actions' }, button, done));
}

/**
 * A button that reads a QR code with the camera, where the browser can.
 * @param {(text: string) => void} onRead
 */
function scanButton(onRead) {
  // @ts-ignore BarcodeDetector is not in every browser's types.
  const Detector = globalThis.BarcodeDetector;
  if (!Detector || !navigator.mediaDevices?.getUserMedia) return h('span', { hidden: true });
  const wrap = h('div', {});
  const button = h('button', { type: 'button', class: 'button button--quiet' }, icon('camera'), 'Scan with the camera');
  wrap.append(button);
  button.addEventListener('click', async () => {
    const video = /** @type {HTMLVideoElement} */ (h('video', { class: 'scanner', muted: true, playsinline: true, 'aria-label': 'Camera view' }));
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
    } catch {
      wrap.replaceChildren(h('p', { class: 'editor__error' }, 'The camera is not available. Paste the code instead.'));
      return;
    }
    video.srcObject = stream;
    wrap.replaceChildren(video);
    await video.play().catch(() => {});
    const detector = new Detector({ formats: ['qr_code'] });
    const stop = () => stream.getTracks().forEach((t) => t.stop());
    const tick = async () => {
      if (!video.isConnected) {
        stop();
        return;
      }
      try {
        const codes = await detector.detect(video);
        const found = codes.find((/** @type {any} */ c) => String(c.rawValue).includes(PREFIX));
        if (found) {
          stop();
          wrap.replaceChildren();
          onRead(String(found.rawValue));
          return;
        }
      } catch {
        // Keep trying while the camera warms up.
      }
      setTimeout(tick, 250);
    };
    tick();
  });
  return wrap;
}

/** @param {unknown} e */
function message(e) {
  return e instanceof Error ? e.message : String(e);
}
