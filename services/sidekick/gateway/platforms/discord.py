"""Discord platform adapter."""
from __future__ import annotations

import asyncio
import logging
import os
from typing import Any, Callable, Optional

from runtime.gateway.platforms.base import BasePlatformAdapter, MessageEvent, MessageType

logger = logging.getLogger(__name__)


class _SendResult(dict):
    def __getattr__(self, name: str) -> Any:
        try:
            return self[name]
        except KeyError as exc:
            raise AttributeError(name) from exc


def check_discord_requirements() -> bool:
    try:
        import discord  # noqa: F401
        return True
    except ImportError:
        return False


class DiscordAdapter(BasePlatformAdapter):
    """Discord bot adapter using discord.py for receive and REST for send."""

    MAX_MESSAGE_LENGTH = 2000

    def __init__(self, config: Any = None):
        super().__init__(config)
        self._token = (
            getattr(config, "token", None)
            or os.getenv("DISCORD_BOT_TOKEN", "")
        ).strip()
        self._client: Any = None
        self._client_task: Optional[asyncio.Task] = None
        self._ready_event: Optional[asyncio.Event] = None
        self._msg_handler: Optional[Callable] = None
        self._fatal_handler: Optional[Callable] = None
        self._session_store: Any = None
        self._busy_handler: Optional[Callable] = None
        self._require_mention = _env_flag("DISCORD_REQUIRE_MENTION", default=False)
        self._allowed_channels = _csv_set(os.getenv("DISCORD_ALLOWED_CHANNELS", ""))
        self._ignored_channels = _csv_set(os.getenv("DISCORD_IGNORED_CHANNELS", ""))
        self._allowed_user_ids = _csv_set(os.getenv("DISCORD_ALLOWED_USERS", ""))
        # Numeric Discord snowflake role IDs only — names / wildcards are ignored.
        self._allowed_role_ids = {
            int(part)
            for part in _csv_set(os.getenv("DISCORD_ALLOWED_ROLES", ""))
            if part.isdigit()
        }
        self._roles_env_configured = bool(os.getenv("DISCORD_ALLOWED_ROLES", "").strip())

    @property
    def fatal_error_retryable(self) -> bool:
        code = str(getattr(self, "_fatal_error_code", "") or "")
        return code not in {"LoginFailure", "PrivilegedIntentsRequired", "MissingToken"}

    def set_message_handler(self, h):
        self._msg_handler = h

    def set_fatal_error_handler(self, h):
        self._fatal_handler = h

    def set_session_store(self, s):
        self._session_store = s

    def set_busy_session_handler(self, h):
        self._busy_handler = h

    async def connect(self) -> bool:
        return await self.start()

    async def disconnect(self):
        await self.stop()

    async def start(self) -> bool:
        from runtime.memory_policy import read_policy, profile_home
        self._policy_home = profile_home()
        if not read_policy(self._policy_home)["discord_agents_enabled"]:
            self._set_fatal("Disabled", "Enable Discord Agents in the Extension & Skill Hub")
            return False
        if not self._token:
            self._set_fatal("MissingToken", "Discord bot token is not configured")
            return False

        try:
            import discord
        except ImportError:
            self._set_fatal("ImportError", "discord.py is not installed")
            return False

        try:
            intents = discord.Intents.default()
            if hasattr(intents, "message_content"):
                intents.message_content = True
            client = discord.Client(intents=intents)
            self._client = client
            self._ready_event = asyncio.Event()

            @client.event
            async def on_ready():
                if self._ready_event and not self._ready_event.is_set():
                    self._ready_event.set()
                logger.info("Discord: connected as %s", getattr(client, "user", "unknown"))

            @client.event
            async def on_message(message):
                await self._on_message(message)

            self._client_task = asyncio.create_task(client.start(self._token))
            await asyncio.wait_for(self._ready_event.wait(), timeout=30)
            return True
        except Exception as exc:
            self._set_fatal(type(exc).__name__, str(exc))
            await self.stop()
            return False

    async def stop(self):
        client = self._client
        task = self._client_task
        self._client = None
        self._client_task = None
        self._ready_event = None

        if client is not None:
            try:
                await client.close()
            except Exception:
                logger.debug("Discord client close failed", exc_info=True)

        if task is not None and not task.done():
            task.cancel()
            try:
                await task
            except asyncio.CancelledError:
                pass
            except Exception:
                logger.debug("Discord client task failed during stop", exc_info=True)

    async def send(self, chat_id: str, message: str = "", **kwargs) -> dict:
        from runtime.memory_policy import read_policy
        if not read_policy(getattr(self, "_policy_home", None))["discord_agents_enabled"]:
            return _SendResult(success=False, error="discord_agents_disabled_enable_in_hub")
        content = kwargs.pop("content", None)
        if content is not None:
            message = content
        metadata = kwargs.get("metadata") or {}
        thread_id = metadata.get("thread_id") or kwargs.get("thread_id")

        if not self._token:
            return _SendResult(
                success=False,
                error="Discord bot token is not configured",
            )

        from tools.send_message_tool import _send_discord

        result = await _send_discord(
            self._token,
            str(chat_id),
            str(message or ""),
            thread_id=str(thread_id) if thread_id else None,
            media_files=kwargs.get("media_files"),
        )
        if result.get("success"):
            return _SendResult(success=True, message_id=result.get("message_id"))
        return _SendResult(
            success=False,
            error=result.get("error") or "Discord send failed",
        )

    def _is_allowed_user(
        self,
        user_id: str,
        author: Any = None,
        *,
        guild: Any = None,
        is_dm: bool = False,
    ) -> tuple[bool, bool]:
        """Return ``(admitted, role_authorized)`` for Discord ingress.

        Role checks are guild-scoped. DMs never gain access from roles unless
        ``discord.dm_role_auth_guild`` names one trusted guild. Configuring
        ``DISCORD_ALLOWED_ROLES`` with zero valid numeric IDs fails closed.
        """
        allowed_users = getattr(self, "_allowed_user_ids", set()) or set()
        allowed_roles = getattr(self, "_allowed_role_ids", set()) or set()
        roles_env_configured = bool(getattr(self, "_roles_env_configured", False))
        has_users = bool(allowed_users)
        has_roles = bool(allowed_roles)

        if roles_env_configured and not has_roles:
            # Misconfigured role allowlist (e.g. names instead of snowflakes).
            return False, False

        if has_users and ("*" in allowed_users or user_id in allowed_users):
            return True, False

        if not has_roles:
            # No role allowlist — admission left to gateway user allowlists /
            # pairing / allow-all flags. Do not claim role authorization.
            return (not has_users and not roles_env_configured), False

        if is_dm or guild is None:
            dm_guild_id = _read_dm_role_auth_guild()
            if dm_guild_id is None or self._client is None:
                return False, False
            dm_guild = self._client.get_guild(dm_guild_id)
            if dm_guild is None:
                return False, False
            if self._guild_member_has_role(dm_guild, user_id, allowed_roles):
                return True, True
            return False, False

        direct_roles = getattr(author, "roles", None) if author is not None else None
        author_guild = getattr(author, "guild", None)
        if direct_roles and (author_guild is None or getattr(author_guild, "id", None) == getattr(guild, "id", None)):
            if any(getattr(role, "id", None) in allowed_roles for role in direct_roles):
                return True, True
        if self._guild_member_has_role(guild, user_id, allowed_roles):
            return True, True
        return False, False

    @staticmethod
    def _guild_member_has_role(guild: Any, user_id: str, allowed_roles: set[int]) -> bool:
        if guild is None or not allowed_roles:
            return False
        try:
            member_id = int(user_id)
        except (TypeError, ValueError):
            return False
        get_member = getattr(guild, "get_member", None)
        member = get_member(member_id) if callable(get_member) else None
        if member is None:
            return False
        roles = getattr(member, "roles", None) or []
        return any(getattr(role, "id", None) in allowed_roles for role in roles)

    async def _on_message(self, message: Any) -> None:
        from runtime.memory_policy import read_policy
        if not read_policy(getattr(self, "_policy_home", None))["discord_agents_enabled"]:
            return
        if self._msg_handler is None:
            return
        author = getattr(message, "author", None)
        if getattr(author, "bot", False):
            return

        channel = getattr(message, "channel", None)
        channel_id = str(getattr(channel, "id", "") or "")
        if channel_id in self._ignored_channels:
            return
        if self._allowed_channels and channel_id not in self._allowed_channels:
            return

        guild = getattr(message, "guild", None)
        is_dm = guild is None
        user_id = str(getattr(author, "id", "") or "")
        admitted, role_authorized = self._is_allowed_user(
            user_id, author, guild=guild, is_dm=is_dm
        )
        # When a role or user allowlist is configured, drop unauthorized
        # messages at the adapter so they never reach gateway auth as allow-all.
        roles_or_users = bool(getattr(self, "_allowed_role_ids", None)) or bool(
            getattr(self, "_allowed_user_ids", None)
        ) or bool(getattr(self, "_roles_env_configured", False))
        if roles_or_users and not admitted:
            return

        content = str(getattr(message, "content", "") or "")
        if self._require_mention and guild is not None:
            user = getattr(self._client, "user", None)
            mentioned = user is not None and user in getattr(message, "mentions", [])
            if not mentioned:
                return
            mention = f"<@{getattr(user, 'id', '')}>"
            nick_mention = f"<@!{getattr(user, 'id', '')}>"
            content = content.replace(mention, "").replace(nick_mention, "").strip()

        event = MessageEvent(
            platform="discord",
            chat_id=channel_id,
            user_id=user_id,
            message_id=str(getattr(message, "id", "") or ""),
            text=content,
            thread_id=_thread_id_for_message(message),
            chat_name=str(getattr(channel, "name", "") or ""),
            user_name=str(
                getattr(author, "display_name", "")
                or getattr(author, "name", "")
                or ""
            ),
            chat_type="dm" if is_dm else "group",
            message_type=MessageType.TEXT,
            raw={
                "guild_id": str(getattr(guild, "id", "") or "")
            },
            role_authorized=bool(role_authorized),
        )
        await self._msg_handler(event)

    def _set_fatal(self, code: str, message: str) -> None:
        self._fatal_error_code = code
        self._fatal_error_message = message
        logger.error("Discord adapter fatal error (%s): %s", code, message)


def _csv_set(value: str) -> set[str]:
    return {part.strip() for part in str(value or "").split(",") if part.strip()}


def _env_flag(name: str, *, default: bool) -> bool:
    raw = os.getenv(name)
    if raw is None:
        return default
    return raw.strip().lower() in {"1", "true", "yes", "on"}


def _read_dm_role_auth_guild() -> Optional[int]:
    """Opt-in guild ID for Discord DM role auth; unset/invalid → fail closed."""
    try:
        from cli.config import load_config

        raw = (load_config().get("discord") or {}).get("dm_role_auth_guild", "")
    except Exception:
        return None
    text = str(raw or "").strip()
    if not text or text == "0" or not text.isdigit():
        return None
    try:
        return int(text)
    except ValueError:
        return None


def _thread_id_for_message(message: Any) -> Optional[str]:
    channel = getattr(message, "channel", None)
    if channel is None:
        return None
    parent = getattr(channel, "parent", None)
    if parent is None:
        return None
    channel_id = getattr(channel, "id", None)
    return str(channel_id) if channel_id is not None else None
