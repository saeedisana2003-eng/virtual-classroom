const socket = io();

// If the connection drops for a moment (phone network, the free server
// waking up), socket.io reconnects by itself — but the server has
// forgotten this user by then (new connection, no class), while the page
// still shows the class. So re-join the same class automatically;
// without this, chat, drawing and voice silently stop working.
socket.on('connect', () => {
    setConnStatus(true);
    if (myClassName) {
        socket.emit('join-class', { className: myClassName, userName: myName, role: myRole, password: myPassword });
    }
});

socket.on('disconnect', () => {
    setConnStatus(false);
    // Drop the dead voice calls; they are rebuilt after the re-join.
    Object.keys(voicePeers).forEach((id) => closePeer(id));
});

function setConnStatus(online) {
    const el = document.getElementById('connStatus');
    if (!el) return;
    el.textContent = online ? '' : (lang === 'fa' ? 'اتصال قطع شد، وصل می‌شم…' : 'Reconnecting…');
    el.classList.toggle('conn-off', !online);
}

// pdf.js and mammoth are bundled locally, so PDFs and Word files work offline too
if (window.pdfjsLib) {
    pdfjsLib.GlobalWorkerOptions.workerSrc = 'pdf.worker.min.js';
}

// ---------- Language: Persian / English ----------
const STR = {
    en: {
        appTitle: 'Virtual Classroom',
        appSubtitle: 'Create a class, share a file, draw on it live.',
        classNamePh: 'Class name',
        yourNamePh: 'Your name',
        teacher: 'Teacher',
        student: 'Student',
        passwordPh: 'Teacher password',
        joinBtn: 'Join class',
        emptyHint: 'The teacher has not shared a file yet.',
        uploadBtn: 'Upload image, PDF or Word',
        modeFile: 'File',
        modeWhite: 'Whiteboard',
        modeBlack: 'Blackboard',
        penColor: 'Pen color',
        muteChatBtn: 'Close chat',
        unmuteChatBtn: 'Open chat',
        clearBtn: 'Clear drawings',
        peopleTitle: 'People in class',
        chatTitle: 'Chat',
        chatPh: 'Write a message...',
        sendBtn: 'Send',
        micOn: 'Mic on',
        micOff: 'Mic off',
        micDenied: 'Microphone not available. Check the browser permission.',
        wrongPassword: 'Wrong teacher password.',
        kickedMsg: 'The teacher removed you from the class.',
        kickBtn: 'Kick',
        online: ' online',
        classTitle: 'Class: ',
        pdfError: 'Could not open this PDF.',
        wordError: 'Could not open this Word file.'
    },
    fa: {
        appTitle: 'کلاس مجازی',
        appSubtitle: 'کلاس بساز، فایل به اشتراک بذار و روش زنده خط بکش.',
        classNamePh: 'نام کلاس',
        yourNamePh: 'نام شما',
        teacher: 'معلم',
        student: 'دانش‌آموز',
        passwordPh: 'رمز معلم',
        joinBtn: 'ورود به کلاس',
        emptyHint: 'معلم هنوز فایلی به اشتراک نگذاشته است.',
        uploadBtn: 'آپلود عکس، PDF یا ورد',
        modeFile: 'فایل',
        modeWhite: 'تخته سفید',
        modeBlack: 'تخته سیاه',
        penColor: 'رنگ قلم',
        muteChatBtn: 'بستن چت',
        unmuteChatBtn: 'باز کردن چت',
        clearBtn: 'پاک کردن خط‌ها',
        peopleTitle: 'افراد کلاس',
        chatTitle: 'چت',
        chatPh: 'پیام بنویس...',
        sendBtn: 'ارسال',
        micOn: 'میکروفن روشن',
        micOff: 'میکروفن خاموش',
        micDenied: 'میکروفن در دسترس نیست. دسترسی مرورگر را بررسی کن.',
        wrongPassword: 'رمز معلم اشتباه است.',
        kickedMsg: 'معلم تو را از کلاس بیرون کرد.',
        kickBtn: 'بیرون کردن',
        online: ' نفر آنلاین',
        classTitle: 'کلاس: ',
        pdfError: 'این PDF باز نشد.',
        wordError: 'این فایل ورد باز نشد.'
    }
};

// Nothing is saved in this app: wipe any data an older version stored.
['vc-saved', 'vc-theme', 'vc-lang'].forEach((key) => {
    try { localStorage.removeItem(key); } catch (err) { /* private mode */ }
});

let lang = 'fa';
function t(key) {
    return (STR[lang] && STR[lang][key]) || STR.en[key] || key;
}

// ---------- Theme: light / dark ----------
let theme = 'light';
function applyTheme() {
    document.documentElement.dataset.theme = theme;
}
function toggleTheme() {
    theme = theme === 'light' ? 'dark' : 'light';
    applyTheme();
}
document.getElementById('themeBtn').addEventListener('click', toggleTheme);
document.getElementById('themeBtnJoin').addEventListener('click', toggleTheme);

// ---------- State ----------
let myRole = 'student';
let myName = '';
let myClassName = '';
let myPassword = ''; // teacher password, kept only in memory for re-join (never saved)
let drawing = false;
let lastPoint = null;
let penColor = '#e53935';
let chatMuted = false;
let pdfDoc = null; // loaded PDF (teacher side only)
let pdfPage = 1;
let boardMode = 'file';
let fileKind = null; // 'image', 'pdf' or 'word'
const linesByMode = { file: [], whiteboard: [], blackboard: [] };
const remoteCursors = {};
let currentUsers = [];
const peerMicOn = {};

// ---------- Language ----------
function applyLang() {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'fa' ? 'rtl' : 'ltr';
    document.querySelectorAll('[data-i18n]').forEach((el) => {
        el.textContent = t(el.dataset.i18n);
    });
    document.querySelectorAll('[data-i18n-ph]').forEach((el) => {
        el.placeholder = t(el.dataset.i18nPh);
    });
    document.querySelectorAll('[data-i18n-title]').forEach((el) => {
        el.title = t(el.dataset.i18nTitle);
    });
    document.getElementById('langBtn').textContent = lang === 'fa' ? 'English' : 'فارسی';
    document.getElementById('langBtnJoin').textContent = lang === 'fa' ? 'English' : 'فارسی';
    applyTheme();
    updateRoleBadge();
    updateMicButton();
    updateChatMuteButton();
    renderUserList();
}
function toggleLang() {
    lang = lang === 'fa' ? 'en' : 'fa';
    applyLang();
}
document.getElementById('langBtn').addEventListener('click', toggleLang);
document.getElementById('langBtnJoin').addEventListener('click', toggleLang);

// ---------- Board ----------
const joinScreen = document.getElementById('joinScreen');
const classScreen = document.getElementById('classScreen');
const boardWrap = document.getElementById('boardWrap');
const boardZoom = document.getElementById('boardZoom');
const boardImage = document.getElementById('boardImage');
const wordView = document.getElementById('wordView');
const canvas = document.getElementById('board');
const ctx = canvas.getContext('2d');
const cursorsBox = document.getElementById('cursors');

function currentLines() {
    return linesByMode[boardMode];
}

function resizeCanvas() {
    canvas.width = boardZoom.clientWidth;
    canvas.height = boardZoom.clientHeight;
    redrawAll();
}

// ---------- Zoom (local view only, not shared) ----------
let zoom = 1;
function applyZoom() {
    boardZoom.style.width = (zoom * 100) + '%';
    boardZoom.style.height = (zoom * 100) + '%';
    document.getElementById('zoomLabel').textContent = Math.round(zoom * 100) + '%';
    resizeCanvas();
}
document.getElementById('zoomInBtn').addEventListener('click', () => {
    zoom = Math.min(3, zoom + 0.25);
    applyZoom();
});
document.getElementById('zoomOutBtn').addEventListener('click', () => {
    zoom = Math.max(0.5, zoom - 0.25);
    applyZoom();
});
document.getElementById('zoomLabel').addEventListener('click', () => {
    zoom = 1;
    applyZoom();
});

function redrawAll() {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    currentLines().forEach((line) => drawLine(line));
}

function drawLine(line) {
    ctx.strokeStyle = line.color;
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(line.x0 * canvas.width, line.y0 * canvas.height);
    ctx.lineTo(line.x1 * canvas.width, line.y1 * canvas.height);
    ctx.stroke();
}

function boardPos(event) {
    const rect = canvas.getBoundingClientRect();
    return {
        x: (event.clientX - rect.left) / rect.width,
        y: (event.clientY - rect.top) / rect.height
    };
}

// Switch the board mode. Only the teacher can switch for everyone.
function setBoardMode(mode, emitIt) {
    boardMode = mode;
    boardWrap.classList.remove('mode-whiteboard', 'mode-blackboard');
    if (mode === 'whiteboard') boardWrap.classList.add('mode-whiteboard');
    if (mode === 'blackboard') boardWrap.classList.add('mode-blackboard');

    // Whiteboard and blackboard hide the shared file; the file shows again in file mode
    if (mode === 'file') {
        boardImage.style.display = fileKind === 'image' || fileKind === 'pdf' ? 'block' : 'none';
        wordView.classList.toggle('hidden', fileKind !== 'word');
        document.getElementById('emptyHint').style.display = fileKind ? 'none' : 'flex';
        document.getElementById('pdfNav').classList.toggle('hidden', !pdfDoc);
    } else {
        boardImage.style.display = 'none';
        wordView.classList.add('hidden');
        document.getElementById('emptyHint').style.display = 'none';
        document.getElementById('pdfNav').classList.add('hidden');
    }

    // Blackboard uses a white pen by default, other modes use red
    penColor = mode === 'blackboard' ? '#ffffff' : '#e53935';
    document.getElementById('penColor').value = penColor;

    document.getElementById('modeFileBtn').classList.toggle('active', mode === 'file');
    document.getElementById('modeWhiteBtn').classList.toggle('active', mode === 'whiteboard');
    document.getElementById('modeBlackBtn').classList.toggle('active', mode === 'blackboard');

    redrawAll();
    if (emitIt && myRole === 'teacher') socket.emit('set-board-mode', mode);
}

document.getElementById('modeFileBtn').addEventListener('click', () => setBoardMode('file', true));
document.getElementById('modeWhiteBtn').addEventListener('click', () => setBoardMode('whiteboard', true));
document.getElementById('modeBlackBtn').addEventListener('click', () => setBoardMode('blackboard', true));
socket.on('board-mode', (mode) => setBoardMode(mode, false));

// ---------- Join ----------
const roleSelect = document.getElementById('role');
const passwordInput = document.getElementById('teacherPassword');
function updatePasswordField() {
    passwordInput.classList.toggle('hidden', roleSelect.value !== 'teacher');
}
roleSelect.addEventListener('change', updatePasswordField);
updatePasswordField();

document.getElementById('joinBtn').addEventListener('click', () => {
    const className = document.getElementById('className').value.trim();
    myName = document.getElementById('userName').value.trim() || 'Guest';
    myRole = roleSelect.value;
    const password = passwordInput.value;
    myPassword = password;
    if (!className) return;
    document.getElementById('joinError').classList.add('hidden');
    socket.emit('join-class', { className, userName: myName, role: myRole, password });
});

socket.on('wrong-password', () => {
    const err = document.getElementById('joinError');
    err.textContent = t('wrongPassword');
    err.classList.remove('hidden');
});

function updateRoleBadge() {
    if (!myClassName) return;
    document.getElementById('classTitle').textContent = t('classTitle') + myClassName;
    document.getElementById('roleBadge').textContent = myRole === 'teacher' ? t('teacher') : t('student');
}

socket.on('joined', (data) => {
    myClassName = data.className;
    myRole = data.role;
    updateRoleBadge();
    document.querySelectorAll('.teacher-only').forEach((el) => {
        el.classList.toggle('hidden', myRole !== 'teacher');
    });
    joinScreen.classList.add('hidden');
    classScreen.classList.remove('hidden');
    resizeCanvas();
    // After a reconnect the mic stream is still alive, but the voice
    // calls are gone: join the voice mesh again so the mic keeps working.
    if (micOn && localStream) {
        socket.emit('voice-join');
        socket.emit('voice-mic', true);
    }
});

socket.on('kicked', () => {
    turnMicOff();
    classScreen.classList.add('hidden');
    joinScreen.classList.remove('hidden');
    const err = document.getElementById('joinError');
    err.textContent = t('kickedMsg');
    err.classList.remove('hidden');
});

// ---------- Shared file: image, PDF page, or Word ----------
document.getElementById('fileInput').addEventListener('change', (event) => {
    const file = event.target.files[0];
    if (!file) return;
    const lowerName = file.name.toLowerCase();

    if (lowerName.endsWith('.docx')) {
        const reader = new FileReader();
        reader.onload = async () => {
            try {
                const result = await mammoth.convertToHtml({ arrayBuffer: reader.result });
                const data = { kind: 'word', name: file.name, html: result.value };
                setBoardMode('file', true);
                showFile(data);
                socket.emit('share-file', data);
            } catch (err) {
                alert(t('wordError'));
            }
        };
        reader.readAsArrayBuffer(file);
        return;
    }

    if (file.type === 'application/pdf' || lowerName.endsWith('.pdf')) {
        const reader = new FileReader();
        reader.onload = async () => {
            try {
                pdfDoc = await pdfjsLib.getDocument({ data: new Uint8Array(reader.result) }).promise;
                pdfPage = 1;
                setBoardMode('file', true);
                renderPdfPage();
            } catch (err) {
                alert(t('pdfError'));
            }
        };
        reader.readAsArrayBuffer(file);
        return;
    }

    pdfDoc = null;
    document.getElementById('pdfNav').classList.add('hidden');
    const reader = new FileReader();
    reader.onload = () => {
        const data = { kind: 'image', name: file.name, dataUrl: reader.result };
        setBoardMode('file', true);
        showFile(data);
        socket.emit('share-file', data);
    };
    reader.readAsDataURL(file);
});

// Render one PDF page to a small JPEG and share it like a photo,
// so students need no PDF software and drawings still work on top.
async function renderPdfPage() {
    if (!pdfDoc) return;
    const page = await pdfDoc.getPage(pdfPage);
    const viewport = page.getViewport({ scale: 1 });
    const scale = 1000 / viewport.width;
    const scaled = page.getViewport({ scale });
    const off = document.createElement('canvas');
    off.width = Math.floor(scaled.width);
    off.height = Math.floor(scaled.height);
    await page.render({ canvasContext: off.getContext('2d'), viewport: scaled }).promise;
    const data = {
        kind: 'pdf',
        name: 'PDF page ' + pdfPage,
        dataUrl: off.toDataURL('image/jpeg', 0.85),
        pdfPage,
        pdfTotal: pdfDoc.numPages
    };
    showFile(data);
    socket.emit('share-file', data);
    // Drawings belong to the previous page
    linesByMode.file.length = 0;
    redrawAll();
    socket.emit('clear-board');
}

document.getElementById('prevPage').addEventListener('click', () => {
    if (!pdfDoc || pdfPage <= 1) return;
    pdfPage--;
    renderPdfPage();
});

document.getElementById('nextPage').addEventListener('click', () => {
    if (!pdfDoc || pdfPage >= pdfDoc.numPages) return;
    pdfPage++;
    renderPdfPage();
});

function showFile(file) {
    fileKind = file.kind || 'image';
    setBoardMode('file', false);
    const label = document.getElementById('pageLabel');
    if (fileKind === 'word') {
        boardImage.style.display = 'none';
        wordView.innerHTML = file.html || '';
        wordView.classList.remove('hidden');
        label.classList.add('hidden');
    } else {
        wordView.classList.add('hidden');
        boardImage.src = file.dataUrl;
        boardImage.style.display = 'block';
        if (file.pdfPage) {
            label.textContent = 'Page ' + file.pdfPage + ' of ' + file.pdfTotal;
            label.classList.remove('hidden');
        } else {
            label.classList.add('hidden');
        }
    }
    document.getElementById('emptyHint').style.display = 'none';
}

socket.on('file-shared', showFile);

// ---------- Drawing ----------
// Only the teacher draws.
function canDraw() {
    return myRole === 'teacher';
}

canvas.addEventListener('mousedown', (event) => {
    if (!canDraw()) return;
    drawing = true;
    lastPoint = boardPos(event);
});

canvas.addEventListener('mousemove', (event) => {
    const pos = boardPos(event);
    sendCursor(pos);
    if (!drawing || !canDraw() || !lastPoint) return;
    const line = { x0: lastPoint.x, y0: lastPoint.y, x1: pos.x, y1: pos.y, color: penColor };
    currentLines().push(line);
    drawLine(line);
    socket.emit('draw', line);
    lastPoint = pos;
});

window.addEventListener('mouseup', () => {
    drawing = false;
    lastPoint = null;
});

socket.on('draw', (line) => {
    currentLines().push(line);
    drawLine(line);
});

socket.on('board-state', (all) => {
    Object.keys(linesByMode).forEach((mode) => {
        linesByMode[mode] = Array.isArray(all[mode]) ? all[mode].slice() : [];
    });
    redrawAll();
});

document.getElementById('penColor').addEventListener('input', (event) => {
    penColor = event.target.value;
});

document.getElementById('clearBtn').addEventListener('click', () => {
    currentLines().length = 0;
    redrawAll();
    socket.emit('clear-board');
});

socket.on('clear-board', (mode) => {
    if (linesByMode[mode]) linesByMode[mode].length = 0;
    if (mode === boardMode) redrawAll();
});

// ---------- Live cursors (throttled) ----------
let lastCursorSent = 0;
function sendCursor(pos) {
    const now = Date.now();
    if (now - lastCursorSent < 40) return;
    lastCursorSent = now;
    socket.emit('cursor-move', pos);
}

socket.on('cursor-move', (data) => {
    let el = remoteCursors[data.name];
    if (!el) {
        el = document.createElement('div');
        el.className = 'remote-cursor';
        el.textContent = data.name;
        cursorsBox.appendChild(el);
        remoteCursors[data.name] = el;
    }
    el.style.left = (data.x * 100) + '%';
    el.style.top = (data.y * 100) + '%';
    el.style.opacity = '1';
    clearTimeout(el._timer);
    el._timer = setTimeout(() => { el.style.opacity = '0'; }, 1500);
});

// ---------- Users in class ----------
function renderUserList() {
    const countEl = document.getElementById('userCount');
    if (countEl) countEl.textContent = currentUsers.length + t('online');
    const list = document.getElementById('userList');
    if (!list) return;
    list.innerHTML = '';
    currentUsers.forEach((user) => {
        const li = document.createElement('li');
        const speaking = (user.id === socket.id && micOn) || peerMicOn[user.id];
        if (speaking) li.classList.add('speaking');
        const dot = document.createElement('span');
        dot.className = 'mic-dot';
        li.appendChild(dot);
        const name = document.createElement('span');
        name.textContent = user.name + (user.role === 'teacher' ? ' (' + t('teacher') + ')' : '');
        li.appendChild(name);
        if (myRole === 'teacher' && user.role === 'student' && user.id !== socket.id) {
            const kick = document.createElement('button');
            kick.className = 'kick-btn';
            kick.title = t('kickBtn');
            kick.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"><line x1="5" y1="12" x2="19" y2="12"/></svg>';
            kick.addEventListener('click', () => socket.emit('kick-user', user.id));
            li.appendChild(kick);
        }
        list.appendChild(li);
    });
}

socket.on('user-list', (users) => {
    currentUsers = users;
    renderUserList();
});

// ---------- Chat ----------
function updateChatMuteButton() {
    const btn = document.getElementById('muteChatBtn');
    if (!btn) return;
    btn.classList.toggle('muted', chatMuted);
    btn.title = chatMuted ? t('unmuteChatBtn') : t('muteChatBtn');
    const input = document.getElementById('chatText');
    const send = document.getElementById('sendBtn');
    const disabled = chatMuted && myRole !== 'teacher';
    input.disabled = disabled;
    send.disabled = disabled;
}

socket.on('chat-muted', (muted) => {
    chatMuted = muted;
    updateChatMuteButton();
});

document.getElementById('muteChatBtn').addEventListener('click', () => {
    socket.emit('toggle-chat-mute');
});

function sendChat() {
    const input = document.getElementById('chatText');
    const text = input.value.trim();
    if (!text) return;
    socket.emit('chat-message', text);
    input.value = '';
}

document.getElementById('sendBtn').addEventListener('click', sendChat);
document.getElementById('chatText').addEventListener('keydown', (event) => {
    if (event.key === 'Enter') sendChat();
});

socket.on('chat-message', (msg) => {
    const box = document.getElementById('chatBox');
    const p = document.createElement('p');
    p.textContent = msg.name + ': ' + msg.text;
    box.appendChild(p);
    box.scrollTop = box.scrollHeight;
});

// ---------- Voice (WebRTC mesh, push-to-talk) ----------
// Audio goes directly between browsers; the server only passes the
// connection signals along. Works on localhost and on HTTPS.
const voicePeers = {}; // socket id -> RTCPeerConnection
const audioEls = {}; // socket id -> <audio> element
let localStream = null;
let micOn = false;

function updateMicButton() {
    const btn = document.getElementById('micBtn');
    btn.classList.toggle('mic-on', micOn);
    btn.classList.toggle('mic-off', !micOn);
    btn.title = micOn ? t('micOn') : t('micOff');
}

function showMicStatus(text) {
    const el = document.getElementById('micStatus');
    el.textContent = text;
    el.classList.remove('hidden');
    setTimeout(() => el.classList.add('hidden'), 5000);
}

async function toggleMic() {
    if (micOn) {
        turnMicOff();
        return;
    }
    try {
        localStream = await navigator.mediaDevices.getUserMedia({ audio: true });
        micOn = true;
        // If a call with the other side already exists (it called us
        // while our mic was off), add the new mic track to it first.
        await addLocalTracksToPeers();
        socket.emit('voice-join');
        socket.emit('voice-mic', true);
        updateMicButton();
        renderUserList();
    } catch (err) {
        showMicStatus(t('micDenied'));
    }
}

function turnMicOff() {
    if (!micOn && !localStream) return;
    micOn = false;
    if (localStream) {
        localStream.getTracks().forEach((track) => track.stop());
        localStream = null;
    }
    socket.emit('voice-leave');
    socket.emit('voice-mic', false);
    Object.keys(voicePeers).forEach((id) => closePeer(id));
    updateMicButton();
    renderUserList();
}

document.getElementById('micBtn').addEventListener('click', toggleMic);

function closePeer(id) {
    if (voicePeers[id]) {
        voicePeers[id].close();
        delete voicePeers[id];
    }
    if (audioEls[id]) {
        audioEls[id].remove();
        delete audioEls[id];
    }
    delete peerMicOn[id];
}

// The other side may already have a call with us from when our mic was
// off: that call was created without any audio track. When our mic comes
// back, add the new track to those calls and re-offer, otherwise the
// other side keeps hearing nothing even though our mic looks on.
async function addLocalTracksToPeers() {
    if (!localStream) return;
    for (const id of Object.keys(voicePeers)) {
        const pc = voicePeers[id];
        if (!pc || pc.signalingState === 'closed') continue;
        let added = false;
        localStream.getTracks().forEach((track) => {
            if (!pc.getSenders().some((sender) => sender.track === track)) {
                pc.addTrack(track, localStream);
                added = true;
            }
        });
        if (!added) continue;
        try {
            const offer = await pc.createOffer();
            await pc.setLocalDescription(offer);
            socket.emit('voice-offer', { to: id, offer });
        } catch (err) { /* the peer will call us again on its next voice-join */ }
    }
}

async function startCall(peerId, initiator) {
    if (voicePeers[peerId]) {
        // A closed call left behind still blocks a fresh one.
        if (voicePeers[peerId].signalingState === 'closed') closePeer(peerId);
        else return;
    }
    const pc = new RTCPeerConnection({
        iceServers: [{ urls: 'stun:stun.l.google.com:19302' }]
    });
    voicePeers[peerId] = pc;
    if (localStream) {
        localStream.getTracks().forEach((track) => pc.addTrack(track, localStream));
    }
    pc.onicecandidate = (event) => {
        if (event.candidate) socket.emit('voice-ice', { to: peerId, candidate: event.candidate });
    };
    pc.ontrack = (event) => {
        let audio = audioEls[peerId];
        if (!audio) {
            audio = document.createElement('audio');
            audio.autoplay = true;
            audio.playsInline = true;
            document.body.appendChild(audio);
            audioEls[peerId] = audio;
        }
        audio.srcObject = event.streams[0];
    };
    if (initiator) {
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        socket.emit('voice-offer', { to: peerId, offer });
    }
}

// The newcomer calls the peers that are already in voice
socket.on('voice-peers', (peers) => {
    peers.forEach((peer) => startCall(peer.id, true));
});

socket.on('voice-peer-joined', (peer) => {
    // The newcomer will call us; we just wait for the offer
});

socket.on('voice-offer', async (data) => {
    try {
        const old = voicePeers[data.from];
        if (old && old.signalingState !== 'stable') {
            // A half-finished call (both sides offered at once):
            // drop it so this offer can land on a fresh call.
            closePeer(data.from);
        }
        await startCall(data.from, false);
        const pc = voicePeers[data.from];
        if (!pc) return;
        await pc.setRemoteDescription(new RTCSessionDescription(data.offer));
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        socket.emit('voice-answer', { to: data.from, answer });
    } catch (err) { /* one failed handshake: the next voice-join retries */ }
});

socket.on('voice-answer', async (data) => {
    const pc = voicePeers[data.from];
    if (!pc) return;
    try {
        await pc.setRemoteDescription(new RTCSessionDescription(data.answer));
    } catch (err) { /* stale answer: the next voice-join retries */ }
});

socket.on('voice-ice', async (data) => {
    const pc = voicePeers[data.from];
    if (pc && data.candidate) {
        try {
            await pc.addIceCandidate(new RTCIceCandidate(data.candidate));
        } catch (err) { /* late candidate: safe to ignore */ }
    }
});

socket.on('voice-peer-left', (data) => closePeer(data.id));

socket.on('voice-mic', (data) => {
    peerMicOn[data.id] = data.on;
    renderUserList();
});

new ResizeObserver(resizeCanvas).observe(boardWrap);
window.addEventListener('resize', resizeCanvas);

// Apply the saved language and theme on load
applyLang();
