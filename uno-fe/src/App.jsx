import React, { useState, useEffect } from 'react';
import io from 'socket.io-client';
import './App.css';

const socket = io('http://localhost:4000');

function App() {
  const [roomId, setRoomId] = useState('');
  const [playerName, setPlayerName] = useState('');
  const [joined, setJoined] = useState(false);
  const [state, setState] = useState(null);
  const [rules, setRules] = useState(null);
  const [chosenColor, setChosenColor] = useState(null);

  useEffect(() => {
    socket.on('updateState', (newState) => setState(newState));
    socket.on('updateRules', (newRules) => setRules(newRules));
    socket.on('gameEnd', (msg) => {
      alert(msg);
      setJoined(false);
      setState(null);
    });
    return () => {
      socket.off('updateState');
      socket.off('updateRules');
      socket.off('gameEnd');
    };
  }, []);

  const createRoom = () => {
    socket.emit('createRoom', (id) => {
      setRoomId(id);
      joinRoom(id);
    });
  };

  const joinRoom = (id = roomId) => {
    if (!playerName || !id) return;
    socket.emit('joinRoom', id, playerName, (res) => {
      if (res === 'ok') setJoined(true);
      else alert(res);
    });
  };

  const toggleRule = (rule, value) => {
    socket.emit('toggleRule', roomId, rule, value);
  };

  const startGame = () => {
    socket.emit('startGame', roomId);
  };

  const playCard = (index) => {
    socket.emit('playCard', roomId, index);
  };

  const drawCard = () => {
    socket.emit('drawCard', roomId);
  };

  const chooseColor = (color) => {
    socket.emit('chooseColor', roomId, color);
    setChosenColor(null);
  };

  if (!joined) {
    return (
      <div className="home">
        <input placeholder="Player Name" value={playerName} onChange={(e) => setPlayerName(e.target.value)} />
        <button onClick={createRoom}>Create Room</button>
        <input placeholder="Room ID" value={roomId} onChange={(e) => setRoomId(e.target.value)} />
        <button onClick={() => joinRoom()}>Join Room</button>
      </div>
    );
  }

  if (!state) return <div>Loading...</div>;

  const isHost = state.host === state.myId;
  const isMyTurn = state.currentPlayerId === state.myId;
  const needChooseColor = state.currentColor === null && isMyTurn;

  return (
    <div className="game">
      {!state.gameStarted ? (
        <div className="lobby">
          <h2>Room: {roomId}</h2>
          <h3>Players:</h3>
          <ul>{state.players.map(p => <li key={p.id}>{p.name}</li>)}</ul>
          {isHost && (
            <>
              <h3>Rules (Toggle On/Off):</h3>
              <ul>
                {Object.keys(state.rules).map(rule => (
                  <li key={rule}>
                    <label>
                      <input
                        type="checkbox"
                        checked={state.rules[rule]}
                        onChange={(e) => toggleRule(rule, e.target.checked)}
                      />
                      {rule === 'stacking' ? 'Stacking draw cards (+2 on +2, +4 on +4, +4 on +2, etc.)' :
                       rule === 'continueAfterWin' ? 'Continue game until one player remains' :
                       rule === 'joinMidGame' ? 'Allow joining mid-game' :
                       rule === 'sevenZero' ? '7: Swap hands, 0: Rotate hands' :
                       rule === 'jumpIn' ? 'Jump-in: Play identical card out of turn' : rule}
                    </label>
                  </li>
                ))}
              </ul>
              <button onClick={startGame} disabled={state.players.length < 2}>Start Game</button>
            </>
          )}
        </div>
      ) : (
        <>
          <div className="players">
            {state.players.map(p => (
              <div key={p.id} className={`player ${p.id === state.currentPlayerId ? 'current' : ''} ${p.out ? 'out' : ''}`}>
                {p.name} ({p.cardCount} cards) {p.out ? '(Out)' : ''}
              </div>
            ))}
          </div>
          <div className="discard">
            <h3>Top Card:</h3>
            <Card card={state.discardTop} />
            {state.drawPenalty > 0 && <p>Draw Penalty: +{state.drawPenalty}</p>}
          </div>
          <div className="hand">
            <h3>Your Hand:</h3>
            {state.myHand.map((card, i) => (
              <Card key={i} card={card} onClick={() => isMyTurn && playCard(i)} />
            ))}
          </div>
          {isMyTurn && <button onClick={drawCard}>Draw Card</button>}
          {needChooseColor && (
            <div className="color-chooser">
              Choose Color:
              <button onClick={() => chooseColor('red')}>Red</button>
              <button onClick={() => chooseColor('green')}>Green</button>
              <button onClick={() => chooseColor('blue')}>Blue</button>
              <button onClick={() => chooseColor('yellow')}>Yellow</button>
            </div>
          )}
        </>
      )}
    </div>
  );
}

function Card({ card, onClick }) {
  if (!card) return null;
  const colorClass = card.color || 'black';
  let content = '';
  if (card.type === 'number') content = card.value;
  else if (card.type === 'draw2') content = '+2';
  else if (card.type === 'draw6') content = '+6';
  else if (card.type === 'skip') content = '⦸';
  else if (card.type === 'reverse') content = '⇄';
  else if (card.type === 'wild') content = 'W';
  else if (card.type === 'wilddraw4') content = 'W+4';
  else if (card.type === 'wilddraw6') content = 'W+6';
  return <div className={`card ${colorClass}`} onClick={onClick}>{content}</div>;
}

export default App;