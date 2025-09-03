const express = require('express');
const app = express();
const http = require('http').createServer(app);
const io = require('socket.io')(http, {
  cors: {
    origin: "http://localhost:5173",
    methods: ["GET", "POST"],
    credentials: true
  }
});

app.use(express.static('../client/build'));

const rooms = {};

function generateRoomId() {
  return Math.random().toString(36).substring(2, 8).toUpperCase();
}

io.on('connection', (socket) => {
  socket.on('createRoom', (callback) => {
    const roomId = generateRoomId();
    rooms[roomId] = {
      players: [],
      host: socket.id,
      rules: {
        stacking: true,
        continueAfterWin: true,
        joinMidGame: true,
        sevenZero: false,
        jumpIn: false,
        callUno: true
      },
      gameStarted: false,
      deck: [],
      discard: [],
      currentPlayer: 0,
      direction: 1,
      currentColor: null,
      drawPenalty: 0,
      turnOrder: []
    };
    socket.join(roomId);
    callback(roomId);
  });

  socket.on('joinRoom', (roomId, playerName, callback) => {
    if (!rooms[roomId]) return callback('no room');
    if (rooms[roomId].players.length >= 20) return callback('full');
    socket.join(roomId);
    const player = { id: socket.id, name: playerName, hand: [], out: false, calledUno: false };
    rooms[roomId].players.push(player);
    if (rooms[roomId].gameStarted && rooms[roomId].rules.joinMidGame) {
      player.hand = drawCards(roomId, 7);
      const currIndex = rooms[roomId].currentPlayer;
      rooms[roomId].turnOrder.splice(currIndex + 1, 0, socket.id);
      rooms[roomId].currentPlayer = currIndex;
    }
    emitUpdateState(roomId);
    callback('ok');
  });

  socket.on('toggleRule', (roomId, rule, value) => {
    if (socket.id !== rooms[roomId].host || rooms[roomId].gameStarted) return;
    rooms[roomId].rules[rule] = value;
    io.to(roomId).emit('updateRules', rooms[roomId].rules);
  });

  socket.on('startGame', (roomId) => {
    const room = rooms[roomId];
    if (socket.id !== room.host || room.gameStarted || room.players.length < 2) return;
    room.gameStarted = true;
    initializeGame(roomId);
    emitUpdateState(roomId);
  });

  socket.on('playCard', (roomId, cardIndex) => {
    const room = rooms[roomId];
    const player = room.players.find(p => p.id === socket.id);
    if (!player || player.out) return;
    const isCurrent = room.turnOrder[room.currentPlayer] === socket.id;
    if (!isCurrent && !room.rules.jumpIn) return;
    const card = player.hand[cardIndex];
    if (!canPlay(roomId, card)) return;
    if (!isCurrent && room.rules.jumpIn) {
      const top = room.discard[room.discard.length - 1];
      if (card.color !== top.color || card.type !== top.type || card.value !== top.value) return;
      room.currentPlayer = room.turnOrder.indexOf(socket.id);
    }
    player.hand.splice(cardIndex, 1);
    room.discard.push(card);
    applyCardEffect(roomId, card);
    if (room.rules.callUno && player.hand.length === 1) {
      player.calledUno = false;
      io.to(roomId).emit('notify', `${player.name} has one card!`);
    }
    if (player.hand.length === 0) {
      player.out = true;
      const turnIndex = room.turnOrder.indexOf(socket.id);
      room.turnOrder.splice(turnIndex, 1);
      if (room.currentPlayer >= turnIndex) room.currentPlayer--;
      if (room.rules.continueAfterWin) {
        if (room.turnOrder.length <= 1) {
          io.to(roomId).emit('gameEnd', 'Game over! Last player remaining: ' + room.players.find(p => !p.out)?.name || 'None');
          delete rooms[roomId];
          return;
        }
      } else {
        io.to(roomId).emit('gameEnd', player.name + ' wins!');
        delete rooms[roomId];
        return;
      }
    }
    if (!isWild(card.type)) nextTurn(roomId);
    emitUpdateState(roomId);
  });

  socket.on('callUno', (roomId) => {
    const room = rooms[roomId];
    const player = room.players.find(p => p.id === socket.id);
    if (!player || player.hand.length !== 1 || !room.rules.callUno) return;
    player.calledUno = true;
    io.to(roomId).emit('notify', `${player.name} called UNO!`);
    emitUpdateState(roomId);
  });

  socket.on('catchUno', (roomId, targetPlayerId) => {
    const room = rooms[roomId];
    const target = room.players.find(p => p.id === targetPlayerId);
    if (!target || target.hand.length !== 1 || target.calledUno || !room.rules.callUno) return;
    target.hand.push(...drawCards(roomId, 4)); // Changed from 2 to 4 cards
    io.to(roomId).emit('notify', `${target.name} failed to call UNO and drew 4 cards!`);
    emitUpdateState(roomId);
  });

  socket.on('drawCard', (roomId) => {
    const room = rooms[roomId];
    if (room.turnOrder[room.currentPlayer] !== socket.id) return;
    const player = room.players.find(p => p.id === socket.id);
    if (room.drawPenalty > 0) {
      const num = room.drawPenalty;
      room.drawPenalty = 0;
      player.hand.push(...drawCards(roomId, num));
    } else {
      player.hand.push(...drawCards(roomId, 1));
    }
    nextTurn(roomId);
    emitUpdateState(roomId);
  });

  socket.on('chooseColor', (roomId, color) => {
    const room = rooms[roomId];
    if (room.turnOrder[room.currentPlayer] !== socket.id) return;
    room.currentColor = color;
    nextTurn(roomId);
    emitUpdateState(roomId);
  });

  socket.on('disconnect', () => {
    for (let roomId in rooms) {
      const room = rooms[roomId];
      const playerIndex = room.players.findIndex(p => p.id === socket.id);
      if (playerIndex > -1) {
        room.players.splice(playerIndex, 1);
        const turnIndex = room.turnOrder.indexOf(socket.id);
        if (turnIndex > -1) {
          room.turnOrder.splice(turnIndex, 1);
          if (room.currentPlayer >= room.turnOrder.length) room.currentPlayer = 0;
        }
        if (room.players.length < 1) {
          delete rooms[roomId];
        } else {
          emitUpdateState(roomId);
        }
        break;
      }
    }
  });
});

function initializeGame(roomId) {
  const room = rooms[roomId];
  room.deck = createDeck();
  shuffle(room.deck);
  room.turnOrder = room.players.map(p => p.id);
  room.currentPlayer = 0;
  room.direction = 1;
  room.players.forEach(p => {
    p.hand = drawCards(roomId, 7);
    p.calledUno = false;
  });
  let firstCard = drawCards(roomId, 1)[0];
  while (['wild', 'wilddraw4', 'wilddraw6', 'draw2', 'draw6', 'skip', 'reverse'].includes(firstCard.type)) {
    room.deck.push(firstCard);
    shuffle(room.deck);
    firstCard = drawCards(roomId, 1)[0];
  }
  room.discard.push(firstCard);
  room.currentColor = firstCard.color;
}

function createDeck() {
  const colors = ['red', 'green', 'blue', 'yellow'];
  let deck = [];
  colors.forEach(color => {
    deck.push({ color, type: 'number', value: 0 });
    for (let v = 1; v <= 9; v++) deck.push({ color, type: 'number', value: v }, { color, type: 'number', value: v });
    for (let i = 0; i < 2; i++) {
      deck.push({ color, type: 'draw2' });
      deck.push({ color, type: 'skip' });
      deck.push({ color, type: 'reverse' });
      deck.push({ color, type: 'draw6' });
    }
  });
  for (let i = 0; i < 4; i++) {
    deck.push({ color: null, type: 'wild' });
    deck.push({ color: null, type: 'wilddraw4' });
  }
  for (let i = 0; i < 6; i++) {
    deck.push({ color: null, type: 'wilddraw6' });
  }
  return deck;
}

function shuffle(array) {
  for (let i = array.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [array[i], array[j]] = [array[j], array[i]];
  }
}

function drawCards(roomId, num) {
  const room = rooms[roomId];
  if (room.deck.length < num) {
    const top = room.discard.pop();
    room.deck = room.discard.splice(0);
    shuffle(room.deck);
    room.discard = [top];
  }
  return room.deck.splice(0, num);
}

function canPlay(roomId, card) {
  const room = rooms[roomId];
  const top = room.discard[room.discard.length - 1];
  if (room.drawPenalty > 0) {
    if (!room.rules.stacking || !isDrawCard(card)) return false;
    return true;
  }
  if (card.color && (card.color === top.color || card.color === room.currentColor)) return true;
  if (card.type === 'number' && card.value === top.value) return true;
  if (['draw2', 'skip', 'reverse', 'draw6'].includes(card.type) && card.type === top.type) return true;
  if (['wild', 'wilddraw4', 'wilddraw6'].includes(card.type)) return true;
  return false;
}

function isDrawCard(card) {
  return ['draw2', 'draw6', 'wilddraw4', 'wilddraw6'].includes(card.type);
}

function isWild(type) {
  return ['wild', 'wilddraw4', 'wilddraw6'].includes(type);
}

function applyCardEffect(roomId, card) {
  const room = rooms[roomId];
  let penaltyAdded = false;
  switch (card.type) {
    case 'reverse':
      room.direction *= -1;
      break;
    case 'skip':
      room.currentPlayer = (room.currentPlayer + room.direction + room.turnOrder.length) % room.turnOrder.length;
      break;
    case 'draw2':
      room.drawPenalty += 2;
      penaltyAdded = true;
      break;
    case 'draw6':
      room.drawPenalty += 6;
      penaltyAdded = true;
      break;
    case 'wilddraw4':
      room.drawPenalty += 4;
      penaltyAdded = true;
      break;
    case 'wilddraw6':
      room.drawPenalty += 6;
      penaltyAdded = true;
      break;
  }
  if (['wild', 'wilddraw4', 'wilddraw6'].includes(card.type)) {
    room.currentColor = null;
    return;
  } else {
    room.currentColor = card.color || room.currentColor;
  }
  if (!penaltyAdded) nextTurn(roomId);
}

function nextTurn(roomId) {
  const room = rooms[roomId];
  room.currentPlayer = (room.currentPlayer + room.direction + room.turnOrder.length) % room.turnOrder.length;
}

function emitUpdateState(roomId) {
  const room = rooms[roomId];
  room.players.forEach(p => {
    const state = {
      players: room.players.map(pl => ({
        id: pl.id,
        name: pl.name,
        cardCount: pl.hand.length,
        out: pl.out,
        calledUno: pl.calledUno
      })),
      myHand: p.hand,
      discardTop: room.discard[room.discard.length - 1],
      currentColor: room.currentColor,
      currentPlayerId: room.turnOrder[room.currentPlayer],
      drawPenalty: room.drawPenalty,
      gameStarted: room.gameStarted,
      rules: room.rules,
      host: room.host,
      myId: p.id
    };
    io.to(p.id).emit('updateState', state);
  });
}

http.listen(4000, () => console.log('Server running on port 4000'));