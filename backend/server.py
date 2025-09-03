from fastapi import FastAPI, APIRouter
from dotenv import load_dotenv
from starlette.middleware.cors import CORSMiddleware
from motor.motor_asyncio import AsyncIOMotorClient
import os
import logging
from pathlib import Path
from pydantic import BaseModel, Field
from typing import List, Dict, Optional, Any
import uuid
from datetime import datetime
import socketio
import random
import asyncio
from enum import Enum

ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / '.env')

# MongoDB connection
mongo_url = os.environ['MONGO_URL']
client = AsyncIOMotorClient(mongo_url)
db = client[os.environ['DB_NAME']]

# Create Socket.IO server with proper configuration
sio = socketio.AsyncServer(
    async_mode='asgi',
    cors_allowed_origins="*",
    logger=True,
    engineio_logger=True,
    transports=['websocket', 'polling']
)

# Create the main app without a prefix  
app = FastAPI()

# Add CORS middleware to main app first
app.add_middleware(
    CORSMiddleware,
    allow_credentials=True,
    allow_origins=os.environ.get('CORS_ORIGINS', '*').split(','),
    allow_methods=["*"],
    allow_headers=["*"],
)

# Create Socket.IO ASGI app with the FastAPI app 
socket_app = socketio.ASGIApp(sio, app)

# Create a router with the /api prefix
api_router = APIRouter(prefix="/api")

# Game state storage
game_rooms: Dict[str, Dict] = {}
player_sessions: Dict[str, Dict] = {}

class CardColor(str, Enum):
    RED = "red"
    BLUE = "blue"
    GREEN = "green"
    YELLOW = "yellow"
    WILD = "wild"

class CardType(str, Enum):
    NUMBER = "number"
    SKIP = "skip"
    REVERSE = "reverse"
    DRAW_TWO = "draw_two"
    WILD = "wild"
    WILD_DRAW_FOUR = "wild_draw_four"
    DRAW_SIX = "draw_six"  # Custom card

class UnoCard(BaseModel):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    color: CardColor
    type: CardType
    value: Optional[int] = None  # For number cards (0-9)

class Player(BaseModel):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    name: str
    cards: List[UnoCard] = []
    socket_id: str
    is_eliminated: bool = False
    position: int = 0

class GameRules(BaseModel):
    stacking_enabled: bool = True  # +2 on +2, +4 on +4, +4 on +2
    elimination_mode: bool = True  # Game continues until 1 player
    power_cards_anytime: bool = True  # Wild cards playable anytime
    mid_game_joining: bool = True  # Players can join mid-game
    custom_cards_enabled: bool = True  # +6 cards and 6 wild cards
    seven_zero_rule: bool = False  # Trading hands on 7s and 0s
    jump_in_rule: bool = False  # Same card can be played out of turn
    progressive_uno: bool = False  # Must draw until playable card
    force_play: bool = False  # Must play if possible
    draw_to_match_color: bool = False  # Draw until color match

class GameRoom(BaseModel):
    id: str = Field(default_factory=lambda: str(uuid.uuid4())[:8].upper())
    players: List[Player] = []
    deck: List[UnoCard] = []
    discard_pile: List[UnoCard] = []
    current_player_index: int = 0
    direction: int = 1  # 1 for clockwise, -1 for counterclockwise
    game_started: bool = False
    game_finished: bool = False
    winner: Optional[str] = None
    rules: GameRules = Field(default_factory=GameRules)
    draw_stack: int = 0  # For stacking draw cards
    current_color: Optional[CardColor] = None
    last_played_card: Optional[UnoCard] = None
    created_at: datetime = Field(default_factory=datetime.utcnow)

# Game logic functions
def create_uno_deck(include_custom_cards: bool = True) -> List[UnoCard]:
    """Create a standard UNO deck with optional custom cards"""
    deck = []
    
    # Standard cards
    colors = [CardColor.RED, CardColor.BLUE, CardColor.GREEN, CardColor.YELLOW]
    
    for color in colors:
        # Number cards (0-9)
        # One 0 card per color
        deck.append(UnoCard(color=color, type=CardType.NUMBER, value=0))
        # Two of each 1-9 per color
        for value in range(1, 10):
            deck.append(UnoCard(color=color, type=CardType.NUMBER, value=value))
            deck.append(UnoCard(color=color, type=CardType.NUMBER, value=value))
        
        # Action cards (2 of each per color)
        for _ in range(2):
            deck.append(UnoCard(color=color, type=CardType.SKIP))
            deck.append(UnoCard(color=color, type=CardType.REVERSE))
            deck.append(UnoCard(color=color, type=CardType.DRAW_TWO))
    
    # Wild cards (4 of each type)
    for _ in range(4):
        deck.append(UnoCard(color=CardColor.WILD, type=CardType.WILD))
        deck.append(UnoCard(color=CardColor.WILD, type=CardType.WILD_DRAW_FOUR))
    
    # Custom cards
    if include_custom_cards:
        # Add 6 more wild cards (total 10 wild cards)
        for _ in range(6):
            deck.append(UnoCard(color=CardColor.WILD, type=CardType.WILD))
        
        # Add +6 cards (2 of each color)
        for color in colors:
            for _ in range(2):
                deck.append(UnoCard(color=color, type=CardType.DRAW_SIX))
    
    random.shuffle(deck)
    return deck

def can_play_card(card: UnoCard, last_card: UnoCard, current_color: CardColor, rules: GameRules) -> bool:
    """Check if a card can be played"""
    # Wild cards can always be played
    if card.type in [CardType.WILD, CardType.WILD_DRAW_FOUR]:
        return True
    
    # Power cards can be played anytime if rule is enabled
    if rules.power_cards_anytime and card.type in [CardType.SKIP, CardType.REVERSE, CardType.DRAW_TWO, CardType.DRAW_SIX]:
        return True
    
    # Color match
    if card.color == current_color:
        return True
    
    # Type/value match
    if card.type == last_card.type:
        return True
    
    if card.type == CardType.NUMBER and last_card.type == CardType.NUMBER:
        return card.value == last_card.value
    
    return False

def get_next_player_index(current_index: int, direction: int, players: List[Player]) -> int:
    """Get next active player index"""
    active_players = [p for p in players if not p.is_eliminated]
    if len(active_players) <= 1:
        return current_index
    
    # Find current player in active list
    current_player = players[current_index]
    try:
        active_index = active_players.index(current_player)
        next_active_index = (active_index + direction) % len(active_players)
        next_player = active_players[next_active_index]
        return players.index(next_player)
    except ValueError:
        # Current player is eliminated, return first active player
        return players.index(active_players[0])

# Socket.IO event handlers
@sio.event
async def connect(sid, environ):
    """Handle client connection"""
    print(f"Client {sid} connected")
    await sio.emit('connected', {'status': 'connected'}, room=sid)

@sio.event
async def disconnect(sid):
    """Handle client disconnection"""
    print(f"Client {sid} disconnected")
    
    # Remove player from any rooms
    if sid in player_sessions:
        room_id = player_sessions[sid].get('room_id')
        if room_id and room_id in game_rooms:
            room = game_rooms[room_id]
            # Remove player
            room['players'] = [p for p in room['players'] if p['socket_id'] != sid]
            
            # Notify other players
            await sio.emit('player_left', {
                'player_id': player_sessions[sid].get('player_id'),
                'players': room['players']
            }, room=room_id)
            
            # Clean up empty room
            if len(room['players']) == 0:
                del game_rooms[room_id]
        
        del player_sessions[sid]

@sio.event
async def create_room(sid, data):
    """Create a new game room"""
    try:
        player_name = data.get('player_name', f'Player{sid[:6]}')
        
        # Create room
        room = GameRoom()
        
        # Create player
        player = Player(
            name=player_name,
            socket_id=sid,
            position=0
        )
        
        room.players.append(player.dict())
        game_rooms[room.id] = room.dict()
        
        # Store player session
        player_sessions[sid] = {
            'room_id': room.id,
            'player_id': player.id,
            'player_name': player_name
        }
        
        # Join socket room
        await sio.enter_room(sid, room.id)
        
        await sio.emit('room_created', {
            'room_id': room.id,
            'player': player.dict(),
            'rules': room.rules.dict()
        }, room=sid)
        
    except Exception as e:
        await sio.emit('error', {'message': str(e)}, room=sid)

@sio.event
async def join_room(sid, data):
    """Join an existing game room"""
    try:
        room_id = data.get('room_id', '').upper()
        player_name = data.get('player_name', f'Player{sid[:6]}')
        
        if room_id not in game_rooms:
            await sio.emit('error', {'message': 'Room not found'}, room=sid)
            return
        
        room = game_rooms[room_id]
        
        # Check if room is full
        if len(room['players']) >= 20:
            await sio.emit('error', {'message': 'Room is full'}, room=sid)
            return
        
        # Check if mid-game joining is allowed
        if room['game_started'] and not room['rules']['mid_game_joining']:
            await sio.emit('error', {'message': 'Cannot join game in progress'}, room=sid)
            return
        
        # Create player
        player = Player(
            name=player_name,
            socket_id=sid,
            position=len(room['players'])
        )
        
        # If game is in progress, give player 7 cards
        if room['game_started']:
            deck = [UnoCard(**card) for card in room['deck']]
            player_cards = []
            for _ in range(7):
                if deck:
                    card = deck.pop()
                    player_cards.append(card)
            player.cards = player_cards
            room['deck'] = [card.dict() for card in deck]
        
        room['players'].append(player.dict())
        
        # Store player session
        player_sessions[sid] = {
            'room_id': room_id,
            'player_id': player.id,
            'player_name': player_name
        }
        
        # Join socket room
        await sio.enter_room(sid, room_id)
        
        # Notify all players
        await sio.emit('player_joined', {
            'player': player.dict(),
            'players': room['players'],
            'game_started': room['game_started']
        }, room=room_id)
        
    except Exception as e:
        await sio.emit('error', {'message': str(e)}, room=sid)

@sio.event
async def update_rules(sid, data):
    """Update game rules"""
    try:
        if sid not in player_sessions:
            await sio.emit('error', {'message': 'Not in a room'}, room=sid)
            return
        
        room_id = player_sessions[sid]['room_id']
        if room_id not in game_rooms:
            await sio.emit('error', {'message': 'Room not found'}, room=sid)
            return
        
        room = game_rooms[room_id]
        
        # Only allow rule changes before game starts
        if room['game_started']:
            await sio.emit('error', {'message': 'Cannot change rules during game'}, room=sid)
            return
        
        # Update rules
        rules = room['rules']
        for key, value in data.get('rules', {}).items():
            if key in rules:
                rules[key] = value
        
        # Notify all players
        await sio.emit('rules_updated', {'rules': rules}, room=room_id)
        
    except Exception as e:
        await sio.emit('error', {'message': str(e)}, room=sid)

@sio.event
async def start_game(sid, data):
    """Start the game"""
    try:
        if sid not in player_sessions:
            await sio.emit('error', {'message': 'Not in a room'}, room=sid)
            return
        
        room_id = player_sessions[sid]['room_id']
        if room_id not in game_rooms:
            await sio.emit('error', {'message': 'Room not found'}, room=sid)
            return
        
        room = game_rooms[room_id]
        
        # Check minimum players
        if len(room['players']) < 2:
            await sio.emit('error', {'message': 'Need at least 2 players to start'}, room=sid)
            return
        
        if room['game_started']:
            await sio.emit('error', {'message': 'Game already started'}, room=sid)
            return
        
        # Create deck
        deck = create_uno_deck(room['rules']['custom_cards_enabled'])
        
        # Deal 7 cards to each player
        for player_data in room['players']:
            player_cards = []
            for _ in range(7):
                if deck:
                    card = deck.pop()
                    player_cards.append(card.dict())
            player_data['cards'] = player_cards
        
        # Set first card
        first_card = deck.pop()
        # Make sure first card is not a wild or action card
        while first_card.type in [CardType.WILD, CardType.WILD_DRAW_FOUR, CardType.DRAW_SIX]:
            deck.insert(0, first_card)
            random.shuffle(deck)
            first_card = deck.pop()
        
        room['deck'] = [card.dict() for card in deck]
        room['discard_pile'] = [first_card.dict()]
        room['current_color'] = first_card.color
        room['last_played_card'] = first_card.dict()
        room['game_started'] = True
        room['current_player_index'] = 0
        
        # Notify all players
        await sio.emit('game_started', {
            'players': room['players'],
            'current_player_index': room['current_player_index'],
            'top_card': first_card.dict(),
            'current_color': room['current_color']
        }, room=room_id)
        
    except Exception as e:
        await sio.emit('error', {'message': str(e)}, room=sid)

@sio.event
async def play_card(sid, data):
    """Play a card"""
    try:
        if sid not in player_sessions:
            await sio.emit('error', {'message': 'Not in a room'}, room=sid)
            return
        
        room_id = player_sessions[sid]['room_id']
        player_id = player_sessions[sid]['player_id']
        
        if room_id not in game_rooms:
            await sio.emit('error', {'message': 'Room not found'}, room=sid)
            return
        
        room = game_rooms[room_id]
        
        if not room['game_started']:
            await sio.emit('error', {'message': 'Game not started'}, room=sid)
            return
        
        # Find current player
        current_player = None
        player_index = None
        for i, player_data in enumerate(room['players']):
            if player_data['id'] == player_id:
                current_player = player_data
                player_index = i
                break
        
        if not current_player:
            await sio.emit('error', {'message': 'Player not found'}, room=sid)
            return
        
        # Check if it's player's turn
        if room['current_player_index'] != player_index:
            await sio.emit('error', {'message': 'Not your turn'}, room=sid)
            return
        
        card_id = data.get('card_id')
        chosen_color = data.get('chosen_color')
        
        # Find the card
        card_to_play = None
        for card_data in current_player['cards']:
            if card_data['id'] == card_id:
                card_to_play = UnoCard(**card_data)
                break
        
        if not card_to_play:
            await sio.emit('error', {'message': 'Card not found'}, room=sid)
            return
        
        # Check if card can be played
        last_card = UnoCard(**room['last_played_card'])
        current_color = CardColor(room['current_color'])
        rules = GameRules(**room['rules'])
        
        if not can_play_card(card_to_play, last_card, current_color, rules):
            await sio.emit('error', {'message': 'Invalid card play'}, room=sid)
            return
        
        # Remove card from player's hand
        current_player['cards'] = [c for c in current_player['cards'] if c['id'] != card_id]
        
        # Add card to discard pile
        room['discard_pile'].append(card_to_play.dict())
        room['last_played_card'] = card_to_play.dict()
        
        # Update current color
        if card_to_play.type in [CardType.WILD, CardType.WILD_DRAW_FOUR]:
            if chosen_color:
                room['current_color'] = chosen_color
        else:
            room['current_color'] = card_to_play.color.value
        
        # Handle card effects
        skip_next = False
        draw_amount = 0
        
        if card_to_play.type == CardType.SKIP:
            skip_next = True
        elif card_to_play.type == CardType.REVERSE:
            room['direction'] *= -1
        elif card_to_play.type == CardType.DRAW_TWO:
            if rules.stacking_enabled:
                room['draw_stack'] += 2
            else:
                draw_amount = 2
        elif card_to_play.type == CardType.WILD_DRAW_FOUR:
            if rules.stacking_enabled:
                room['draw_stack'] += 4
            else:
                draw_amount = 4
        elif card_to_play.type == CardType.DRAW_SIX:
            if rules.stacking_enabled:
                room['draw_stack'] += 6
            else:
                draw_amount = 6
        
        # Check for UNO (one card left)
        has_uno = len(current_player['cards']) == 1
        
        # Check for win
        has_won = len(current_player['cards']) == 0
        if has_won:
            if rules.elimination_mode:
                current_player['is_eliminated'] = True
                # Check if only one player remains
                active_players = [p for p in room['players'] if not p['is_eliminated']]
                if len(active_players) == 1:
                    room['game_finished'] = True
                    room['winner'] = active_players[0]['id']
            else:
                room['game_finished'] = True
                room['winner'] = player_id
        
        # Move to next player
        room['current_player_index'] = get_next_player_index(
            room['current_player_index'], 
            room['direction'], 
            [Player(**p) for p in room['players']]
        )
        
        if skip_next and not has_won:
            room['current_player_index'] = get_next_player_index(
                room['current_player_index'], 
                room['direction'], 
                [Player(**p) for p in room['players']]
            )
        
        # Handle drawing cards
        if draw_amount > 0:
            next_player = room['players'][room['current_player_index']]
            deck = [UnoCard(**card) for card in room['deck']]
            
            for _ in range(draw_amount):
                if deck:
                    card = deck.pop()
                    next_player['cards'].append(card.dict())
            
            room['deck'] = [card.dict() for card in deck]
            
            # Skip next player's turn
            room['current_player_index'] = get_next_player_index(
                room['current_player_index'], 
                room['direction'], 
                [Player(**p) for p in room['players']]
            )
        
        # Notify all players
        await sio.emit('card_played', {
            'player_id': player_id,
            'card': card_to_play.dict(),
            'current_color': room['current_color'],
            'current_player_index': room['current_player_index'],
            'players': room['players'],
            'has_uno': has_uno,
            'has_won': has_won,
            'game_finished': room['game_finished'],
            'winner': room.get('winner'),
            'draw_stack': room['draw_stack']
        }, room=room_id)
        
    except Exception as e:
        await sio.emit('error', {'message': str(e)}, room=sid)

@sio.event
async def draw_card(sid, data):
    """Draw a card from deck"""
    try:
        if sid not in player_sessions:
            await sio.emit('error', {'message': 'Not in a room'}, room=sid)
            return
        
        room_id = player_sessions[sid]['room_id']
        player_id = player_sessions[sid]['player_id']
        
        if room_id not in game_rooms:
            await sio.emit('error', {'message': 'Room not found'}, room=sid)
            return
        
        room = game_rooms[room_id]
        
        # Find player
        current_player = None
        player_index = None
        for i, player_data in enumerate(room['players']):
            if player_data['id'] == player_id:
                current_player = player_data
                player_index = i
                break
        
        if not current_player:
            await sio.emit('error', {'message': 'Player not found'}, room=sid)
            return
        
        # Check if it's player's turn
        if room['current_player_index'] != player_index:
            await sio.emit('error', {'message': 'Not your turn'}, room=sid)
            return
        
        deck = [UnoCard(**card) for card in room['deck']]
        
        # Handle draw stack
        draw_amount = max(1, room['draw_stack'])
        room['draw_stack'] = 0
        
        # Draw cards
        drawn_cards = []
        for _ in range(draw_amount):
            if deck:
                card = deck.pop()
                current_player['cards'].append(card.dict())
                drawn_cards.append(card.dict())
        
        room['deck'] = [card.dict() for card in deck]
        
        # Move to next player
        room['current_player_index'] = get_next_player_index(
            room['current_player_index'], 
            room['direction'], 
            [Player(**p) for p in room['players']]
        )
        
        # Notify all players
        await sio.emit('card_drawn', {
            'player_id': player_id,
            'cards_drawn': len(drawn_cards),
            'current_player_index': room['current_player_index'],
            'players': room['players']
        }, room=room_id)
        
        # Send drawn cards to player
        await sio.emit('cards_received', {'cards': drawn_cards}, room=sid)
        
    except Exception as e:
        await sio.emit('error', {'message': str(e)}, room=sid)

@sio.event
async def get_room_state(sid, data):
    """Get current room state"""
    try:
        if sid not in player_sessions:
            await sio.emit('error', {'message': 'Not in a room'}, room=sid)
            return
        
        room_id = player_sessions[sid]['room_id']
        if room_id not in game_rooms:
            await sio.emit('error', {'message': 'Room not found'}, room=sid)
            return
        
        room = game_rooms[room_id]
        
        await sio.emit('room_state', {
            'room_id': room_id,
            'players': room['players'],
            'game_started': room['game_started'],
            'game_finished': room['game_finished'],
            'current_player_index': room['current_player_index'],
            'current_color': room['current_color'],
            'last_played_card': room['last_played_card'],
            'rules': room['rules'],
            'draw_stack': room['draw_stack']
        }, room=sid)
        
    except Exception as e:
        await sio.emit('error', {'message': str(e)}, room=sid)

# API Routes
@api_router.get("/")
async def root():
    return {"message": "UNO Game Server"}

@api_router.get("/rules")
async def get_all_rules():
    """Get all available UNO rules"""
    return {
        "standard_rules": {
            "stacking_enabled": "Allow stacking of draw cards (+2 on +2, +4 on +4, +4 on +2)",
            "elimination_mode": "Game continues until only one player remains",
            "power_cards_anytime": "Wild and action cards can be played anytime",
            "mid_game_joining": "Players can join during an ongoing game",
            "custom_cards_enabled": "Include +6 cards and additional wild cards"
        },
        "optional_rules": {
            "seven_zero_rule": "Playing 7 swaps hands with another player, 0 rotates hands",
            "jump_in_rule": "Players can play identical cards out of turn",
            "progressive_uno": "Must draw cards until a playable card is found",
            "force_play": "Must play a card if possible, cannot choose to draw",
            "draw_to_match_color": "Must draw cards until matching the current color"
        },
        "card_types": {
            "number_cards": "0-9 in each color (red, blue, green, yellow)",
            "action_cards": "Skip, Reverse, Draw Two (+2)",
            "wild_cards": "Wild, Wild Draw Four (+4)",
            "custom_cards": "Draw Six (+6), Additional Wild cards"
        }
    }

# Include the router in the main app
app.include_router(api_router)

# Configure logging
logging.basicConfig(
    level=logging.INFO,
    format='%(asctime)s - %(name)s - %(levelname)s - %(message)s'
)
logger = logging.getLogger(__name__)

@app.on_event("shutdown")
async def shutdown_db_client():
    client.close()

# Export socket_app as the main application for uvicorn
app = socket_app