"""Regression tests for internal Boolean names and existing database/API fields."""
import unittest
from sqlalchemy import create_engine, text
from sqlalchemy.orm import Session
from models import Base, User, Role, ApiKey
import api_keys
import permissions


class BooleanAttributeTests(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine('sqlite:///:memory:')
        Base.metadata.create_all(self.engine)
        self.db = Session(self.engine)

    def tearDown(self):
        self.db.close()
        self.engine.dispose()

    def test_user_column_name_and_state_preserved(self):
        row = User(username='reviewer', active=False)
        self.db.add(row)
        self.db.commit()
        self.assertFalse(row.active)
        self.assertEqual(self.db.execute(text('SELECT is_active FROM users')).scalar_one(), 0)
        row.active = True
        self.db.commit()
        self.assertEqual(self.db.execute(text('SELECT is_active FROM users')).scalar_one(), 1)

    def test_system_role_seed_and_custom_role(self):
        permissions.seed_system_roles(self.db)
        self.db.add(Role(name='custom', permissions=[], system_role=False))
        self.db.commit()
        self.assertTrue(self.db.get(Role, 'admin').system_role)
        self.assertFalse(self.db.get(Role, 'custom').system_role)
        self.assertEqual(self.db.execute(text("SELECT is_system FROM roles WHERE name='admin'")).scalar_one(), 1)
        self.db.get(Role, 'admin').system_role = False
        self.db.commit()
        permissions.seed_system_roles(self.db)
        self.assertTrue(self.db.get(Role, 'admin').system_role)

    def test_api_key_revocation_and_column_name(self):
        row, presented = api_keys.generate(self.db, 'test-key')
        self.assertEqual(api_keys.verify(self.db, presented).id, row.id)
        row.active = False
        self.db.commit()
        self.assertIsNone(api_keys.verify(self.db, presented))
        self.assertEqual(self.db.execute(text('SELECT is_active FROM api_keys')).scalar_one(), 0)
        self.assertFalse(self.db.get(ApiKey, row.id).active)

    def test_user_api_serialization(self):
        try:
            from main import UserOut
        except ModuleNotFoundError as error:
            self.skipTest(str(error))
        row = User(username='reviewer', active=False)
        self.db.add(row)
        self.db.commit()
        data = UserOut.model_validate(row).model_dump(by_alias=True)
        self.assertIn('is_active', data)
        self.assertFalse(data['is_active'])
        self.assertNotIn('active', data)
