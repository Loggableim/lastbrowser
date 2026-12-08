import json
import os
import unittest
from pathlib import Path

from tools.mail_imap import (
    get_space_config,
    redact_mail_config_for_api,
    resolve_inbox_imap_password,
    write_space_mail_config,
)
from web.api.helpers import redact_config_for_api


class DaybreakSecurityTests(unittest.TestCase):
    def test_redact_mail_config_for_api_strips_passwords(self):
        config = {
            "inboxes": [
                {
                    "id": "mail",
                    "imap_user": "a@example.com",
                    "imap_pass": "secret-pass",
                    "smtp_pass": "secret-pass",
                }
            ]
        }
        redacted = redact_mail_config_for_api(config)
        inbox = redacted["inboxes"][0]
        self.assertNotIn("imap_pass", inbox)
        self.assertNotIn("smtp_pass", inbox)
        self.assertTrue(inbox["has_imap_password"])
        self.assertTrue(inbox["has_smtp_password"])

    def test_redact_mail_config_for_api_treats_encrypted_fields_as_present(self):
        config = {
            "inboxes": [
                {
                    "id": "mail",
                    "imap_user": "a@example.com",
                    "imap_pass_enc": "gAAAAABfake",
                    "smtp_pass_enc": "gAAAAABfake",
                }
            ]
        }
        redacted = redact_mail_config_for_api(config)
        inbox = redacted["inboxes"][0]
        self.assertNotIn("imap_pass_enc", inbox)
        self.assertNotIn("smtp_pass_enc", inbox)
        self.assertTrue(inbox["has_imap_password"])
        self.assertTrue(inbox["has_smtp_password"])

    def test_get_space_config_migrates_plaintext_passwords_on_load(self):
        import tempfile

        with tempfile.TemporaryDirectory() as tmp:
            home = Path(tmp)
            space_dir = home / "spaces" / "demo"
            space_dir.mkdir(parents=True)
            mail_path = space_dir / "mail.json"
            mail_path.write_text(
                json.dumps(
                    {
                        "inboxes": [
                            {
                                "id": "mail",
                                "imap_user": "a@example.com",
                                "imap_pass": "plain-secret",
                                "smtp_pass": "plain-secret",
                            }
                        ]
                    }
                ),
                encoding="utf-8",
            )
            loaded = get_space_config("demo", home=home)
            self.assertIsNotNone(loaded)
            inbox = loaded["inboxes"][0]
            self.assertNotIn("imap_pass", inbox)
            self.assertNotIn("smtp_pass", inbox)
            self.assertIn("imap_pass_enc", inbox)

            on_disk = json.loads(mail_path.read_text(encoding="utf-8"))
            disk_inbox = on_disk["inboxes"][0]
            self.assertNotIn("imap_pass", disk_inbox)
            self.assertNotIn("smtp_pass", disk_inbox)
            self.assertIn("imap_pass_enc", disk_inbox)
            # POSIX owner-only mode; Windows ACL semantics ignore chmod bits.
            if os.name != "nt":
                mode = mail_path.stat().st_mode & 0o777
                self.assertEqual(mode, 0o600)

            self.assertEqual(resolve_inbox_imap_password(inbox, home=home), "plain-secret")

    def test_write_space_mail_config_encrypts_before_persist(self):
        import tempfile

        with tempfile.TemporaryDirectory() as tmp:
            home = Path(tmp)
            write_space_mail_config(
                "demo",
                {
                    "inboxes": [
                        {
                            "id": "mail",
                            "imap_user": "a@example.com",
                            "imap_pass": "write-secret",
                            "smtp_pass": "write-secret",
                        }
                    ]
                },
                home=home,
            )
            mail_path = home / "spaces" / "demo" / "mail.json"
            saved = json.loads(mail_path.read_text(encoding="utf-8"))
            inbox = saved["inboxes"][0]
            self.assertNotIn("imap_pass", inbox)
            self.assertIn("imap_pass_enc", inbox)
            self.assertEqual(resolve_inbox_imap_password(inbox, home=home), "write-secret")

    def test_redact_config_for_api_masks_nested_secrets(self):
        payload = {
            "model": {"provider": "openai", "api_key": "sk-live-secret"},
            "discord": {"bots": {"bot": {"token": "discord-token"}}},
        }
        redacted = redact_config_for_api(payload)
        self.assertEqual(redacted["model"]["api_key"], "••••••")
        self.assertEqual(redacted["discord"]["bots"]["bot"]["token"], "••••••")

    def test_archive_member_count_limit(self):
        from web.api import upload as upload_mod

        with self.assertRaises(ValueError):
            upload_mod._enforce_archive_member_limits(
                "deep/file.txt",
                members_seen=upload_mod._MAX_ARCHIVE_MEMBERS + 1,
                path_bytes_total=0,
            )


if __name__ == "__main__":
    unittest.main()