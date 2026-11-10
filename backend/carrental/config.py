import logging
import os
import secrets

log = logging.getLogger(__name__)


def load_dotenv(path=".env"):
    if not os.path.isfile(path):
        return
    with open(path, encoding="utf-8") as fh:
        for line in fh:
            line = line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            key, _, value = line.partition("=")
            os.environ.setdefault(key.strip(), value.strip().strip('"').strip("'"))


def build_config(overrides=None):
    load_dotenv()
    secret = (overrides or {}).get("SECRET_KEY") or os.environ.get("SECRET_KEY")
    if not secret:
        secret = secrets.token_hex(32)
        log.warning("SECRET_KEY not set - using a random key. "
                    "Logins will be invalidated on every restart.")
    cfg = {
        "DB_HOST": os.environ.get("DB_HOST", "127.0.0.1"),
        "DB_PORT": int(os.environ.get("DB_PORT", "3306")),
        "DB_USER": os.environ.get("DB_USER", "root"),
        "DB_PASSWORD": os.environ.get("DB_PASSWORD", ""),
        "DB_NAME": os.environ.get("DB_NAME", "car_rental"),
        "SECRET_KEY": secret,
        "TOKEN_MAX_AGE": int(float(os.environ.get("TOKEN_HOURS", "8")) * 3600),
        "CORS_ORIGINS": os.environ.get("CORS_ORIGINS", "*"),
        "PASSWORD_HASH_METHOD": "pbkdf2:sha256:600000",
        "DB_MODE": os.environ.get("DB_MODE", "mysql").lower(),
        "SQLITE_PATH": os.environ.get("SQLITE_PATH", "car_rental.db"),
        "DB_FACTORY": None,
    }
    if overrides:
        cfg.update(overrides)
    return cfg
