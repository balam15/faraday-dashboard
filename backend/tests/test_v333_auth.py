import importlib
import os
import secrets
import unittest
from datetime import timedelta
from unittest.mock import patch


class AuthTests(unittest.TestCase):
    def test_expiration_and_signature(self):
        with patch.dict(os.environ, {"SECRET_KEY": secrets.token_hex(32)}):
            try:
                auth = importlib.import_module("auth")
            except ModuleNotFoundError as exc:
                self.skipTest(str(exc))
            token = auth.create_access_token({"sub": "demo"})
            self.assertEqual(auth.decode_token(token)["sub"], "demo")
            expired = auth.create_access_token({"sub": "demo"}, timedelta(seconds=-60))
            self.assertIsNone(auth.decode_token(expired))
            header, payload, signature = token.split(".")
            corrupted = ("A" if signature[0] != "A" else "B") + signature[1:]
            self.assertIsNone(auth.decode_token(".".join((header, payload, corrupted))))
