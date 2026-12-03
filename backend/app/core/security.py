import base64
import hashlib

from cryptography.fernet import Fernet, InvalidToken


def _to_fernet(raw_key: str) -> Fernet:
    """Build a Fernet instance from a valid Fernet key or derive one via SHA-256."""
    stripped = raw_key.strip()
    if not stripped:
        raise ValueError("ENCRYPTION_KEY cannot be empty.")

    try:
        return Fernet(stripped.encode("utf-8"))
    except (ValueError, TypeError):
        digest = hashlib.sha256(stripped.encode("utf-8")).digest()
        derived = base64.urlsafe_b64encode(digest)
        return Fernet(derived)


def generate_fernet_key() -> str:
    """Generate a fresh URL-safe base64 Fernet key."""
    return Fernet.generate_key().decode("utf-8")


def encrypt_secret(plaintext: str, encryption_key: str) -> str:
    """Encrypt an API key or secret for storage at rest."""
    if not plaintext:
        return ""
    fernet = _to_fernet(encryption_key)
    return fernet.encrypt(plaintext.encode("utf-8")).decode("utf-8")


def decrypt_secret(ciphertext: str, encryption_key: str) -> str:
    """Decrypt a stored secret; raises ValueError if key or token is invalid."""
    if not ciphertext:
        return ""
    fernet = _to_fernet(encryption_key)
    try:
        return fernet.decrypt(ciphertext.encode("utf-8")).decode("utf-8")
    except InvalidToken as exc:
        raise ValueError("Unable to decrypt stored secret with current ENCRYPTION_KEY.") from exc


def mask_secret(plaintext: str) -> str:
    """Return a non-reversible masked representation of an API key."""
    cleaned = plaintext.strip()
    if not cleaned:
        return "local-no-key"
    if len(cleaned) <= 8:
        return "••••"
    return f"{cleaned[:3]}...{cleaned[-4:]}"
