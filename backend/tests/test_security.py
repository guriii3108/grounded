import pytest

from app.core.security import (
    decrypt_secret,
    encrypt_secret,
    generate_fernet_key,
    mask_secret,
)


def test_encrypt_decrypt_roundtrip_with_fernet_key() -> None:
    key = generate_fernet_key()
    secret = "sk-proj-supersecret-1234567890"
    encrypted = encrypt_secret(secret, key)

    assert encrypted != secret
    assert decrypt_secret(encrypted, key) == secret


def test_encrypt_decrypt_roundtrip_with_passphrase() -> None:
    key = "my-local-dev-passphrase"
    secret = "sk-ant-api03-abcdef123456"
    encrypted = encrypt_secret(secret, key)

    assert decrypt_secret(encrypted, key) == secret


def test_decrypt_with_wrong_key_raises() -> None:
    encrypted = encrypt_secret("sk-secret-value", generate_fernet_key())
    with pytest.raises(ValueError, match="Unable to decrypt"):
        decrypt_secret(encrypted, generate_fernet_key())


def test_empty_secret_handling() -> None:
    key = generate_fernet_key()
    assert encrypt_secret("", key) == ""
    assert decrypt_secret("", key) == ""


def test_mask_secret_variants() -> None:
    assert mask_secret("") == "local-no-key"
    assert mask_secret("short") == "••••"
    assert mask_secret("sk-proj-1234567890") == "sk-...7890"
