import React, { useState, useEffect, useCallback } from 'react';
import { io } from 'socket.io-client';
import './App.css';
import { Button } from './components/ui/button';
import { Input } from './components/ui/input';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './components/ui/card';
import { Badge } from './components/ui/badge';
import { Switch } from './components/ui/switch';
import { Label } from './components/ui/label';
import { Separator } from './components/ui/separator';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from './components/ui/dialog';
import { ScrollArea } from './components/ui/scroll-area';
import { Tabs, TabsContent, TabsList, TabsTrigger } from './components/ui/tabs';
import { Alert, AlertDescription } from './components/ui/alert';
import { 
  Users, 
  Play, 
  Settings, 
  CreditCard as Cards, 
  Shuffle,
  Crown,
  AlertCircle,
  Info,
  Plus,
  RotateCcw,
  Zap
} from 'lucide-react';
import { toast } from 'sonner';

const BACKEND_URL = process.env.REACT_APP_BACKEND_URL;

// UNO Card component
const UnoCard = ({ card, onClick, selected, canPlay, isSmall = false }) => {
  const getCardColor = () => {
    const colors = {
      red: 'bg-red-500',
      blue: 'bg-blue-500', 
      green: 'bg-green-500',
      yellow: 'bg-yellow-400',
      wild: 'bg-gradient-to-br from-purple-600 to-pink-600'
    };
    return colors[card.color] || 'bg-gray-400';
  };

  const getCardIcon = () => {
    switch (card.type) {
      case 'skip': return <Zap className="w-4 h-4" />;
      case 'reverse': return <RotateCcw className="w-4 h-4" />;
      case 'draw_two': return <Plus className="w-4 h-4" />;
      case 'wild': return <Zap className="w-4 h-4" />;
      case 'wild_draw_four': return <Zap className="w-4 h-4" />;
      case 'draw_six': return <Plus className="w-6 h-6" />;
      default: return null;
    }
  };

  const getCardText = () => {
    if (card.type === 'number') return card.value;
    if (card.type === 'draw_two') return '+2';
    if (card.type === 'wild_draw_four') return '+4';
    if (card.type === 'draw_six') return '+6';
    if (card.type === 'wild') return 'W';
    return card.type.toUpperCase();
  };

  return (
    <div
      className={`
        ${isSmall ? 'w-16 h-24' : 'w-20 h-32'} 
        ${getCardColor()} 
        rounded-lg border-2 border-white shadow-lg cursor-pointer transition-all duration-200
        ${canPlay ? 'hover:scale-110 hover:shadow-xl' : 'opacity-50'}
        ${selected ? 'ring-4 ring-amber-400 scale-105' : ''}
        flex flex-col items-center justify-center text-white font-bold
        ${isSmall ? 'text-xs' : 'text-lg'}
      `}
      onClick={onClick}
    >
      <div className="flex flex-col items-center justify-center h-full">
        {getCardIcon()}
        <span className={`${isSmall ? 'text-xs' : 'text-lg'} font-bold`}>
          {getCardText()}
        </span>
      </div>
    </div>
  );
};

// Color selector for wild cards
const ColorSelector = ({ onSelect, isOpen }) => {
  if (!isOpen) return null;

  const colors = [
    { name: 'red', bg: 'bg-red-500' },
    { name: 'blue', bg: 'bg-blue-500' },
    { name: 'green', bg: 'bg-green-500' },
    { name: 'yellow', bg: 'bg-yellow-400' }
  ];

  return (
    <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50">
      <div className="bg-white rounded-lg p-6 shadow-xl">
        <h3 className="text-lg font-bold mb-4 text-center">Choose a color:</h3>
        <div className="grid grid-cols-2 gap-4">
          {colors.map(color => (
            <button
              key={color.name}
              className={`w-16 h-16 ${color.bg} rounded-lg hover:scale-110 transition-transform`}
              onClick={() => onSelect(color.name)}
            />
          ))}
        </div>
      </div>
    </div>
  );
};

// Rules management component
const RulesManager = ({ rules, onUpdateRules, gameStarted }) => {
  const ruleDescriptions = {
    stacking_enabled: "Stack draw cards (+2 on +2, +4 on +4, +4 on +2)",
    elimination_mode: "Game continues until only one player remains",
    power_cards_anytime: "Wild and action cards can be played anytime",
    mid_game_joining: "Players can join during an ongoing game",
    custom_cards_enabled: "Include +6 cards and additional wild cards",
    seven_zero_rule: "Playing 7 swaps hands, 0 rotates hands",
    jump_in_rule: "Play identical cards out of turn",
    progressive_uno: "Draw until playable card is found",
    force_play: "Must play if possible, cannot draw",
    draw_to_match_color: "Draw until color matches"
  };

  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">
          <Settings className="w-4 h-4 mr-2" />
          Rules
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-2xl max-h-[80vh]">
        <DialogHeader>
          <DialogTitle>Game Rules</DialogTitle>
          <DialogDescription>
            Configure the rules for your UNO game
          </DialogDescription>
        </DialogHeader>
        
        <ScrollArea className="h-[60vh] pr-4">
          <div className="space-y-6">
            <div>
              <h4 className="font-semibold mb-3 text-green-600">Core Rules (Recommended)</h4>
              <div className="space-y-3">
                {Object.entries(ruleDescriptions).slice(0, 5).map(([key, description]) => (
                  <div key={key} className="flex items-center justify-between">
                    <div className="flex-1">
                      <Label htmlFor={key} className="font-medium">
                        {key.replace(/_/g, ' ').replace(/\b\w/g, l => l.toUpperCase())}
                      </Label>
                      <p className="text-sm text-gray-600 mt-1">{description}</p>
                    </div>
                    <Switch
                      id={key}
                      checked={rules[key]}
                      onCheckedChange={(checked) => onUpdateRules({ [key]: checked })}
                      disabled={gameStarted}
                    />
                  </div>
                ))}
              </div>
            </div>

            <Separator />

            <div>
              <h4 className="font-semibold mb-3 text-blue-600">Optional Rules</h4>
              <div className="space-y-3">
                {Object.entries(ruleDescriptions).slice(5).map(([key, description]) => (
                  <div key={key} className="flex items-center justify-between">
                    <div className="flex-1">
                      <Label htmlFor={key} className="font-medium">
                        {key.replace(/_/g, ' ').replace(/\b\w/g, l => l.toUpperCase())}
                      </Label>
                      <p className="text-sm text-gray-600 mt-1">{description}</p>
                    </div>
                    <Switch
                      id={key}
                      checked={rules[key]}
                      onCheckedChange={(checked) => onUpdateRules({ [key]: checked })}
                      disabled={gameStarted}
                    />
                  </div>
                ))}
              </div>
            </div>
          </div>
        </ScrollArea>

        {gameStarted && (
          <Alert>
            <AlertCircle className="h-4 w-4" />
            <AlertDescription>
              Rules cannot be changed during an active game.
            </AlertDescription>
          </Alert>
        )}
      </DialogContent>
    </Dialog>
  );
};

function App() {
  // Connection state
  const [socket, setSocket] = useState(null);
  const [connected, setConnected] = useState(false);
  
  // Game state
  const [gameState, setGameState] = useState('menu'); // menu, lobby, game
  const [roomId, setRoomId] = useState('');
  const [playerName, setPlayerName] = useState('');
  const [players, setPlayers] = useState([]);
  const [currentPlayerId, setCurrentPlayerId] = useState('');
  const [myCards, setMyCards] = useState([]);
  const [selectedCard, setSelectedCard] = useState(null);
  const [currentPlayerIndex, setCurrentPlayerIndex] = useState(0);
  const [topCard, setTopCard] = useState(null);
  const [currentColor, setCurrentColor] = useState('');
  const [gameStarted, setGameStarted] = useState(false);
  const [gameFinished, setGameFinished] = useState(false);
  const [winner, setWinner] = useState(null);
  const [drawStack, setDrawStack] = useState(0);
  const [showColorSelector, setShowColorSelector] = useState(false);
  const [rules, setRules] = useState({
    stacking_enabled: true,
    elimination_mode: true,
    power_cards_anytime: true,
    mid_game_joining: true,
    custom_cards_enabled: true,
    seven_zero_rule: false,
    jump_in_rule: false,
    progressive_uno: false,
    force_play: false,
    draw_to_match_color: false
  });

  // Socket connection  
  useEffect(() => {
    const newSocket = io(BACKEND_URL, {
      transports: ['polling', 'websocket'],
      timeout: 10000,
      forceNew: true
    });

    newSocket.on('connect', () => {
      setConnected(true);
      console.log('Socket.io connected successfully');
      toast.success('Connected to game server!');
    });

    newSocket.on('disconnect', () => {
      setConnected(false);
      console.log('Socket.io disconnected');
      toast.error('Disconnected from server');
    });

    newSocket.on('connect_error', (error) => {
      setConnected(false);
      console.error('Socket.io connection error:', error);
      toast.error(`Connection error: ${error.message}`);
    });

    // Game events
    newSocket.on('room_created', (data) => {
      setRoomId(data.room_id);
      setCurrentPlayerId(data.player.id);
      setGameState('lobby');
      setRules(data.rules);
      toast.success(`Room created: ${data.room_id}`);
    });

    newSocket.on('player_joined', (data) => {
      setPlayers(data.players);
      toast.info(`${data.player.name} joined the game`);
    });

    newSocket.on('player_left', (data) => {
      setPlayers(data.players);
      toast.info('A player left the game');
    });

    newSocket.on('rules_updated', (data) => {
      setRules(data.rules);
    });

    newSocket.on('game_started', (data) => {
      setPlayers(data.players);
      setCurrentPlayerIndex(data.current_player_index);
      setTopCard(data.top_card);
      setCurrentColor(data.current_color);
      setGameStarted(true);
      setGameState('game');
      
      // Set my cards
      const myPlayer = data.players.find(p => p.id === currentPlayerId);
      if (myPlayer) {
        setMyCards(myPlayer.cards);
      }
      
      toast.success('Game started!');
    });

    newSocket.on('card_played', (data) => {
      setPlayers(data.players);
      setCurrentPlayerIndex(data.current_player_index);
      setTopCard(data.card);
      setCurrentColor(data.current_color);
      setDrawStack(data.draw_stack);
      
      // Update my cards
      const myPlayer = data.players.find(p => p.id === currentPlayerId);
      if (myPlayer) {
        setMyCards(myPlayer.cards);
      }

      if (data.has_won) {
        if (data.game_finished) {
          setGameFinished(true);
          setWinner(data.winner);
          toast.success('Game finished!');
        } else {
          toast.info(`Player eliminated! Game continues...`);
        }
      }
    });

    newSocket.on('card_drawn', (data) => {
      setPlayers(data.players);
      setCurrentPlayerIndex(data.current_player_index);
      
      // Update my cards
      const myPlayer = data.players.find(p => p.id === currentPlayerId);
      if (myPlayer) {
        setMyCards(myPlayer.cards);
      }
    });

    newSocket.on('cards_received', (data) => {
      // Cards are already updated in the player data
      toast.info(`Drew ${data.cards.length} card(s)`);
    });

    newSocket.on('room_state', (data) => {
      setRoomId(data.room_id);
      setPlayers(data.players);
      setGameStarted(data.game_started);
      setGameFinished(data.game_finished);
      setCurrentPlayerIndex(data.current_player_index);
      setCurrentColor(data.current_color);
      setTopCard(data.last_played_card);
      setRules(data.rules);
      setDrawStack(data.draw_stack);
      
      // Update my cards
      const myPlayer = data.players.find(p => p.socket_id === newSocket.id);
      if (myPlayer) {
        setCurrentPlayerId(myPlayer.id);
        setMyCards(myPlayer.cards);
        setGameState(data.game_started ? 'game' : 'lobby');
      }
    });

    newSocket.on('error', (data) => {
      toast.error(data.message);
    });

    setSocket(newSocket);

    return () => {
      newSocket.close();
    };
  }, []);

  // Game functions
  const createRoom = () => {
    if (!playerName.trim()) {
      toast.error('Please enter your name');
      return;
    }
    socket.emit('create_room', { player_name: playerName });
  };

  const joinRoom = () => {
    if (!playerName.trim() || !roomId.trim()) {
      toast.error('Please enter your name and room ID');
      return;
    }
    socket.emit('join_room', { room_id: roomId.toUpperCase(), player_name: playerName });
  };

  const startGame = () => {
    socket.emit('start_game', {});
  };

  const updateRules = (newRules) => {
    socket.emit('update_rules', { rules: newRules });
  };

  const canPlayCard = useCallback((card) => {
    if (!topCard) return false;
    
    // Wild cards can always be played
    if (card.type === 'wild' || card.type === 'wild_draw_four') {
      return true;
    }
    
    // Power cards can be played anytime if rule is enabled
    if (rules.power_cards_anytime && ['skip', 'reverse', 'draw_two', 'draw_six'].includes(card.type)) {
      return true;
    }
    
    // Color match
    if (card.color === currentColor) {
      return true;
    }
    
    // Type/value match
    if (card.type === topCard.type) {
      return true;
    }
    
    if (card.type === 'number' && topCard.type === 'number') {
      return card.value === topCard.value;
    }
    
    return false;
  }, [topCard, currentColor, rules.power_cards_anytime]);

  const playCard = (card, chosenColor = null) => {
    if (card.type === 'wild' || card.type === 'wild_draw_four') {
      if (!chosenColor) {
        setSelectedCard(card);
        setShowColorSelector(true);
        return;
      }
    }
    
    socket.emit('play_card', {
      card_id: card.id,
      chosen_color: chosenColor
    });
    
    setSelectedCard(null);
    setShowColorSelector(false);
  };

  const drawCard = () => {
    socket.emit('draw_card', {});
  };

  const handleColorSelect = (color) => {
    if (selectedCard) {
      playCard(selectedCard, color);
    }
  };

  const isMyTurn = () => {
    if (!players[currentPlayerIndex]) return false;
    return players[currentPlayerIndex].id === currentPlayerId;
  };

  const getCurrentPlayerName = () => {
    return players[currentPlayerIndex]?.name || '';
  };

  // Render functions
  const renderMenu = () => (
    <div className="min-h-screen bg-gradient-to-br from-orange-400 via-red-500 to-pink-600 flex items-center justify-center p-4">
      <Card className="w-full max-w-md shadow-2xl">
        <CardHeader className="text-center">
          <CardTitle className="text-3xl font-bold text-transparent bg-clip-text bg-gradient-to-r from-orange-600 to-red-600">
            UNO Game
          </CardTitle>
          <CardDescription>
            Multiplayer UNO with custom rules and real-time gameplay
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div>
            <Label htmlFor="playerName">Your Name</Label>
            <Input
              id="playerName"
              type="text"
              placeholder="Enter your name"
              value={playerName}
              onChange={(e) => setPlayerName(e.target.value)}
              onKeyPress={(e) => e.key === 'Enter' && createRoom()}
            />
          </div>
          
          <div className="space-y-2">
            <Button onClick={createRoom} className="w-full" disabled={!connected}>
              <Users className="w-4 h-4 mr-2" />
              Create Room
            </Button>
            
            <div className="relative">
              <Separator className="my-4" />
              <span className="absolute left-1/2 top-1/2 transform -translate-x-1/2 -translate-y-1/2 bg-white px-2 text-sm text-gray-500">
                or
              </span>
            </div>
            
            <Input
              type="text"
              placeholder="Enter Room ID"
              value={roomId}
              onChange={(e) => setRoomId(e.target.value.toUpperCase())}
              onKeyPress={(e) => e.key === 'Enter' && joinRoom()}
            />
            <Button onClick={joinRoom} variant="outline" className="w-full" disabled={!connected}>
              Join Room
            </Button>
          </div>

          {!connected && (
            <Alert>
              <AlertCircle className="h-4 w-4" />
              <AlertDescription>
                Connecting to server...
              </AlertDescription>
            </Alert>
          )}
        </CardContent>
      </Card>
    </div>
  );

  const renderLobby = () => (
    <div className="min-h-screen bg-gradient-to-br from-green-400 via-blue-500 to-purple-600 p-4">
      <div className="max-w-4xl mx-auto">
        <Card className="shadow-2xl">
          <CardHeader>
            <div className="flex justify-between items-center">
              <div>
                <CardTitle className="text-2xl">Room: {roomId}</CardTitle>
                <CardDescription>
                  Waiting for players... ({players.length}/20)
                </CardDescription>
              </div>
              <div className="flex gap-2">
                <RulesManager 
                  rules={rules} 
                  onUpdateRules={updateRules}
                  gameStarted={gameStarted}
                />
                <Button onClick={() => setGameState('menu')} variant="outline">
                  Leave Room
                </Button>
              </div>
            </div>
          </CardHeader>
          <CardContent>
            <div className="grid md:grid-cols-2 gap-6">
              <div>
                <h3 className="font-semibold mb-3 flex items-center">
                  <Users className="w-4 h-4 mr-2" />
                  Players ({players.length})
                </h3>
                <ScrollArea className="h-60 border rounded p-4">
                  <div className="space-y-2">
                    {players.map((player, index) => (
                      <div key={player.id} className="flex items-center justify-between p-2 bg-gray-50 rounded">
                        <span className="font-medium">{player.name}</span>
                        {player.id === currentPlayerId && (
                          <Badge variant="secondary">You</Badge>
                        )}
                      </div>
                    ))}
                  </div>
                </ScrollArea>
              </div>

              <div>
                <h3 className="font-semibold mb-3 flex items-center">
                  <Settings className="w-4 h-4 mr-2" />
                  Active Rules
                </h3>
                <ScrollArea className="h-60 border rounded p-4">
                  <div className="space-y-2">
                    {Object.entries(rules).map(([key, value]) => (
                      value && (
                        <div key={key} className="flex items-center gap-2">
                          <div className="w-2 h-2 bg-green-500 rounded-full" />
                          <span className="text-sm">
                            {key.replace(/_/g, ' ').replace(/\b\w/g, l => l.toUpperCase())}
                          </span>
                        </div>
                      )
                    ))}
                  </div>
                </ScrollArea>
              </div>
            </div>

            <div className="mt-6 flex justify-center">
              <Button 
                onClick={startGame} 
                size="lg"
                disabled={players.length < 2}
                className="bg-gradient-to-r from-green-500 to-blue-500 hover:from-green-600 hover:to-blue-600"
              >
                <Play className="w-4 h-4 mr-2" />
                Start Game
              </Button>
            </div>

            {players.length < 2 && (
              <Alert className="mt-4">
                <Info className="h-4 w-4" />
                <AlertDescription>
                  Need at least 2 players to start the game.
                </AlertDescription>
              </Alert>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );

  const renderGame = () => (
    <div className="min-h-screen bg-gradient-to-br from-indigo-900 via-purple-900 to-pink-900 p-4">
      <div className="max-w-7xl mx-auto">
        {/* Game Header */}
        <Card className="mb-4 shadow-xl">
          <CardContent className="p-4">
            <div className="flex justify-between items-center">
              <div className="flex items-center gap-4">
                <Badge variant="outline" className="text-lg px-3 py-1">
                  Room: {roomId}
                </Badge>
                {isMyTurn() ? (
                  <Badge className="bg-green-500 text-lg px-3 py-1">
                    Your Turn
                  </Badge>
                ) : (
                  <Badge variant="secondary" className="text-lg px-3 py-1">
                    {getCurrentPlayerName()}'s Turn
                  </Badge>
                )}
              </div>
              
              <div className="flex items-center gap-4">
                {drawStack > 0 && (
                  <Badge variant="destructive" className="text-lg px-3 py-1">
                    Draw Stack: +{drawStack}
                  </Badge>
                )}
                <div className="flex items-center gap-2">
                  <span className="text-sm font-medium">Current Color:</span>
                  <div className={`w-6 h-6 rounded-full border-2 border-white ${
                    currentColor === 'red' ? 'bg-red-500' :
                    currentColor === 'blue' ? 'bg-blue-500' :
                    currentColor === 'green' ? 'bg-green-500' :
                    currentColor === 'yellow' ? 'bg-yellow-400' :
                    'bg-gradient-to-br from-purple-600 to-pink-600'
                  }`} />
                </div>
              </div>
            </div>
          </CardContent>
        </Card>

        <div className="grid lg:grid-cols-4 gap-6">
          {/* Game Board */}
          <div className="lg:col-span-3">
            <Card className="shadow-xl">
              <CardContent className="p-6">
                {/* Center area with discard pile */}
                <div className="flex justify-center items-center mb-8">
                  <div className="text-center">
                    <h3 className="text-lg font-semibold mb-4">Discard Pile</h3>
                    {topCard ? (
                      <UnoCard card={topCard} />
                    ) : (
                      <div className="w-20 h-32 bg-gray-300 rounded-lg flex items-center justify-center">
                        <Cards className="w-8 h-8 text-gray-500" />
                      </div>
                    )}
                  </div>
                </div>

                {/* Player's hand */}
                <div className="mt-8">
                  <div className="flex justify-between items-center mb-4">
                    <h3 className="text-lg font-semibold">Your Cards ({myCards.length})</h3>
                    <div className="flex gap-2">
                      <Button
                        onClick={drawCard}
                        disabled={!isMyTurn()}
                        variant="outline"
                        size="sm"
                      >
                        <Shuffle className="w-4 h-4 mr-2" />
                        Draw Card
                      </Button>
                    </div>
                  </div>
                  
                  <ScrollArea className="w-full">
                    <div className="flex gap-2 pb-4">
                      {myCards.map((card) => (
                        <UnoCard
                          key={card.id}
                          card={card}
                          onClick={() => isMyTurn() && canPlayCard(card) && playCard(card)}
                          canPlay={isMyTurn() && canPlayCard(card)}
                          selected={selectedCard?.id === card.id}
                        />
                      ))}
                    </div>
                  </ScrollArea>
                </div>
              </CardContent>
            </Card>
          </div>

          {/* Players sidebar */}
          <div>
            <Card className="shadow-xl">
              <CardHeader>
                <CardTitle className="text-lg flex items-center">
                  <Users className="w-4 h-4 mr-2" />
                  Players
                </CardTitle>
              </CardHeader>
              <CardContent>
                <ScrollArea className="h-96">
                  <div className="space-y-3">
                    {players.map((player, index) => (
                      <div
                        key={player.id}
                        className={`p-3 rounded-lg border ${
                          index === currentPlayerIndex 
                            ? 'bg-green-50 border-green-200' 
                            : player.is_eliminated 
                              ? 'bg-red-50 border-red-200 opacity-50'
                              : 'bg-gray-50 border-gray-200'
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-2">
                            {index === currentPlayerIndex && (
                              <Crown className="w-4 h-4 text-yellow-500" />
                            )}
                            <span className="font-medium text-sm">
                              {player.name}
                              {player.id === currentPlayerId && ' (You)'}
                            </span>
                          </div>
                          <Badge variant="outline" size="sm">
                            {player.cards?.length || 0}
                          </Badge>
                        </div>
                        
                        {player.is_eliminated && (
                          <div className="mt-1">
                            <Badge variant="destructive" size="sm">
                              Eliminated
                            </Badge>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </ScrollArea>
              </CardContent>
            </Card>

            {gameFinished && (
              <Card className="mt-4 shadow-xl">
                <CardContent className="p-4 text-center">
                  <Crown className="w-12 h-12 text-yellow-500 mx-auto mb-2" />
                  <h3 className="text-xl font-bold text-green-600">Game Over!</h3>
                  {winner && (
                    <p className="text-lg mt-2">
                      Winner: {players.find(p => p.id === winner)?.name}
                    </p>
                  )}
                  <Button 
                    onClick={() => setGameState('menu')}
                    className="mt-4 w-full"
                  >
                    Back to Menu
                  </Button>
                </CardContent>
              </Card>
            )}
          </div>
        </div>
      </div>

      {/* Color Selector Modal */}
      <ColorSelector
        isOpen={showColorSelector}
        onSelect={handleColorSelect}
      />
    </div>
  );

  // Main render
  return (
    <div className="App">
      {gameState === 'menu' && renderMenu()}
      {gameState === 'lobby' && renderLobby()}
      {gameState === 'game' && renderGame()}
    </div>
  );
}

export default App;