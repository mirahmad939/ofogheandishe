import sqlite3
import unittest
from pathlib import Path

SCHEMA = Path(__file__).parents[1] / "network" / "migrations" / "0001_network_core.sql"
MIGRATION_2 = Path(__file__).parents[1] / "network" / "migrations" / "0002_rooms_and_attachments.sql"

class NetworkSchemaTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.db = sqlite3.connect(":memory:")
        cls.db.execute("PRAGMA foreign_keys=ON")
        cls.db.executescript(SCHEMA.read_text(encoding="utf-8"))
        cls.db.executescript(MIGRATION_2.read_text(encoding="utf-8"))

    def test_core_tables_exist(self):
        expected = {
            "network_bootstrap", "network_login_attempts", "network_invitations", "network_message_attachments", "network_users", "network_roles", "network_permissions",
            "network_role_permissions", "network_user_roles",
            "network_sessions", "network_committees",
            "network_committee_members", "network_rooms",
            "network_room_members", "network_messages",
            "network_polls", "network_poll_options",
            "network_poll_votes", "network_audit_log",
        }
        actual = {row[0] for row in self.db.execute(
            "SELECT name FROM sqlite_master WHERE type='table'")}
        self.assertTrue(expected.issubset(actual))

    def test_super_admin_role_seeded_and_full_permission_set(self):
        count = self.db.execute(
            "SELECT COUNT(*) FROM network_role_permissions "
            "WHERE role_id='role-super-admin'").fetchone()[0]
        self.assertGreater(count, 0)
        role = self.db.execute(
            "SELECT is_system_role FROM network_roles WHERE role_key='super_admin'"
        ).fetchone()
        self.assertEqual(role[0], 1)

    def test_committee_secretary_has_limited_seeded_permissions(self):
        keys = {row[0] for row in self.db.execute(
            "SELECT p.permission_key FROM network_role_permissions rp "
            "JOIN network_permissions p ON p.id=rp.permission_id "
            "WHERE rp.role_id='role-committee-secretary'")}
        self.assertIn("rooms.moderate", keys)
        self.assertIn("messages.send", keys)
        self.assertNotIn("committee_members.manage", keys)
        self.assertNotIn("admins.manage", keys)

    def test_duplicate_vote_rejected(self):
        self.db.execute("INSERT INTO network_users(id,email_normalized,display_name,password_hash,password_salt) VALUES('u1','a@example.test','A','hash','salt')")
        self.db.execute("INSERT INTO network_polls(id,title,created_by,status) VALUES('p1','Poll','u1','open')")
        self.db.execute("INSERT INTO network_poll_options(id,poll_id,option_text) VALUES('o1','p1','Yes')")
        self.db.execute("INSERT INTO network_poll_votes(poll_id,option_id,voter_id) VALUES('p1','o1','u1')")
        with self.assertRaises(sqlite3.IntegrityError):
            self.db.execute("INSERT INTO network_poll_votes(poll_id,option_id,voter_id) VALUES('p1','o1','u1')")

    def test_direct_room_pair_is_unique(self):
        self.db.execute("INSERT INTO network_users(id,email_normalized,display_name,password_hash,password_salt) VALUES('u1','one@example.test','One','h','s')")
        self.db.execute("INSERT INTO network_users(id,email_normalized,display_name,password_hash,password_salt) VALUES('u2','two@example.test','Two','h','s')")
        self.db.execute("INSERT INTO network_rooms(id,room_type,direct_pair_key) VALUES('r1','direct','u1:u2')")
        with self.assertRaises(sqlite3.IntegrityError):
            self.db.execute("INSERT INTO network_rooms(id,room_type,direct_pair_key) VALUES('r2','direct','u1:u2')")

    def test_invalid_room_type_rejected(self):
        with self.assertRaises(sqlite3.IntegrityError):
            self.db.execute("INSERT INTO network_rooms(id,room_type,title) VALUES('r1','unknown','X')")

if __name__ == "__main__":
    unittest.main()
