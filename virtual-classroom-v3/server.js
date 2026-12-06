const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

// One shared teacher password, given by Sana to the teachers.
// Students need no password. Note: anyone with this code can see it,
// so for real hosting this should become one account per teacher.
const TEACHER_PASSWORD = 'sana1405';

app.use(express.static(path.join(__dirname, 'public')));

// One entry per class: users, shared file, drawings per board mode,
// and the teacher's toggles (chat muted, board mode).
const rooms = {};

io.on('connection', (socket) => {
    let currentRoom = null;
    let userName = '';
    let role = 'student';

    socket.on('join-class', (data) => {
        const className = (data.className || '').trim();
        userName = (data.userName || 'Guest').trim();
        const wantedRole = data.role === 'teacher' ? 'teacher' : 'student';
        if (!className) return;

        // Only teachers need a password, and it must match.
        if (wantedRole === 'teacher' && data.password !== TEACHER_PASSWORD) {
            socket.emit('wrong-password');
            return;
        }
        role = wantedRole;
        currentRoom = className;

        socket.join(currentRoom);
        if (!rooms[currentRoom]) {
            rooms[currentRoom] = {
                users: {},
                file: null,
                lines: { file: [], whiteboard: [], blackboard: [] },
                chatMuted: false,
                boardMode: 'file'
            };
        }
        rooms[currentRoom].users[socket.id] = { name: userName, role };

        socket.emit('joined', { className: currentRoom, role });
        socket.emit('chat-muted', rooms[currentRoom].chatMuted);
        socket.emit('board-mode', rooms[currentRoom].boardMode);
        sendUserList(currentRoom);

        // Late joiners see the current file and drawings
        const room = rooms[currentRoom];
        if (room.file) socket.emit('file-shared', room.file);
        socket.emit('board-state', room.lines);
    });

    socket.on('share-file', (file) => {
        if (!currentRoom || role !== 'teacher') return;
        rooms[currentRoom].file = file;
        socket.to(currentRoom).emit('file-shared', file);
    });

    socket.on('set-board-mode', (mode) => {
        if (!currentRoom || role !== 'teacher') return;
        if (!['file', 'whiteboard', 'blackboard'].includes(mode)) return;
        rooms[currentRoom].boardMode = mode;
        io.to(currentRoom).emit('board-mode', mode);
    });

    socket.on('draw', (line) => {
        if (!currentRoom || role !== 'teacher') return;
        const mode = rooms[currentRoom].boardMode;
        rooms[currentRoom].lines[mode].push(line);
        if (rooms[currentRoom].lines[mode].length > 2000) {
            rooms[currentRoom].lines[mode].shift();
        }
        socket.to(currentRoom).emit('draw', line);
    });

    socket.on('cursor-move', (pos) => {
        if (!currentRoom) return;
        socket.to(currentRoom).emit('cursor-move', { x: pos.x, y: pos.y, name: userName, role });
    });

    socket.on('clear-board', () => {
        if (!currentRoom || role !== 'teacher') return;
        const mode = rooms[currentRoom].boardMode;
        rooms[currentRoom].lines[mode] = [];
        io.to(currentRoom).emit('clear-board', mode);
    });

    // Teacher only: remove a student from the class
    socket.on('kick-user', (targetId) => {
        if (!currentRoom || role !== 'teacher') return;
        const target = io.sockets.sockets.get(targetId);
        const targetUser = rooms[currentRoom].users[targetId];
        if (!target || !targetUser || targetUser.role !== 'student') return;
        delete rooms[currentRoom].users[targetId];
        target.emit('kicked');
        target.leave(currentRoom);
        sendUserList(currentRoom);
    });

    // Teacher only: open or close the chat for students
    socket.on('toggle-chat-mute', () => {
        if (!currentRoom || role !== 'teacher') return;
        rooms[currentRoom].chatMuted = !rooms[currentRoom].chatMuted;
        io.to(currentRoom).emit('chat-muted', rooms[currentRoom].chatMuted);
    });

    socket.on('chat-message', (text) => {
        if (!currentRoom || !text) return;
        // When the chat is muted, only the teacher can write
        if (rooms[currentRoom].chatMuted && role !== 'teacher') return;
        io.to(currentRoom).emit('chat-message', { name: userName, role, text });
    });

    // ---- Voice (WebRTC mesh): the server only passes signals along ----

    socket.on('voice-join', () => {
        if (!currentRoom) return;
        const peers = Object.keys(rooms[currentRoom].users)
            .filter((id) => id !== socket.id)
            .map((id) => ({ id, name: rooms[currentRoom].users[id].name }));
        socket.emit('voice-peers', peers);
        socket.to(currentRoom).emit('voice-peer-joined', { id: socket.id, name: userName });
    });

    socket.on('voice-offer', (data) => {
        if (!currentRoom || !data || !data.to) return;
        io.to(data.to).emit('voice-offer', { from: socket.id, offer: data.offer });
    });

    socket.on('voice-answer', (data) => {
        if (!currentRoom || !data || !data.to) return;
        io.to(data.to).emit('voice-answer', { from: socket.id, answer: data.answer });
    });

    socket.on('voice-ice', (data) => {
        if (!currentRoom || !data || !data.to) return;
        io.to(data.to).emit('voice-ice', { from: socket.id, candidate: data.candidate });
    });

    socket.on('voice-mic', (on) => {
        if (!currentRoom) return;
        socket.to(currentRoom).emit('voice-mic', { id: socket.id, on: !!on });
    });

    socket.on('voice-leave', () => {
        if (!currentRoom) return;
        socket.to(currentRoom).emit('voice-peer-left', { id: socket.id });
    });

    socket.on('disconnect', () => {
        if (!currentRoom || !rooms[currentRoom]) return;
        socket.to(currentRoom).emit('voice-peer-left', { id: socket.id });
        delete rooms[currentRoom].users[socket.id];
        if (Object.keys(rooms[currentRoom].users).length === 0) {
            delete rooms[currentRoom];
        } else {
            sendUserList(currentRoom);
        }
    });

    function sendUserList(roomName) {
        const users = Object.entries(rooms[roomName].users).map(([id, user]) => ({
            id,
            name: user.name,
            role: user.role
        }));
        io.to(roomName).emit('user-list', users);
    }
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
    console.log('Virtual classroom running on http://localhost:' + PORT);
});
