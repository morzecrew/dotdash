"""Telegram's Bot API, for alerts: sendMessage alone, as plain text."""

import logging

import httpx

API = "https://api.telegram.org"
TIMEOUT = 10
# httpx logs every request's URL at INFO, and the bot's token is in it.
logging.getLogger("httpx").setLevel(logging.WARNING)


class Failed(Exception):
    """Why a message wasn't sent, never with the token in it."""


async def send(token: str, chat: str, text: str, proxy: str | None = None) -> None:
    """Sends text to chat as the bot whose token this is, through proxy when
    one is given. Raises Failed."""
    try:
        async with httpx.AsyncClient(proxy=proxy, timeout=TIMEOUT) as client:
            r = await client.post(f"{API}/bot{token}/sendMessage", json={"chat_id": chat, "text": text})
        ok, why = (body := r.json()).get("ok") is True, body.get("description")
    except Exception as e:
        raise Failed(f"Telegram didn't answer: {str(e).replace(token, '<token>') or type(e).__name__}") from None
    if not ok:
        raise Failed(f"Telegram refused it: {why or f'HTTP {r.status_code}'}")
