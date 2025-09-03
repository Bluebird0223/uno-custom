#!/usr/bin/env python3
"""
Main entry point for the UNO game server.
This ensures Socket.IO is properly served.
"""

from server import socket_app

# Export the socket_app as the main ASGI application
app = socket_app

if __name__ == "__main__":
    import uvicorn
    uvicorn.run("main:app", host="0.0.0.0", port=8001, reload=True)