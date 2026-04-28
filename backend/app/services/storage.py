"""Supabase Storage upload/download service."""
from __future__ import annotations

from app.config import get_settings


def _client():
    from supabase import create_client
    s = get_settings()
    return create_client(s.SUPABASE_URL, s.SUPABASE_SERVICE_KEY)


async def upload_file(bucket: str, path: str, file_bytes: bytes, content_type: str) -> str:
    """Upload file to Supabase Storage. Returns the public URL."""
    client = _client()
    client.storage.from_(bucket).upload(
        path,
        file_bytes,
        {"content-type": content_type, "upsert": "true"},
    )
    return client.storage.from_(bucket).get_public_url(path)


async def get_download_url(bucket: str, path: str) -> str:
    """Get a signed download URL (valid for 1 hour)."""
    client = _client()
    response = client.storage.from_(bucket).create_signed_url(path, 3600)
    return response["signedURL"]
