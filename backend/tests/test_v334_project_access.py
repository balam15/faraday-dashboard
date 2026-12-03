import unittest
from types import SimpleNamespace
from sqlalchemy import create_engine
from sqlalchemy.orm import Session
from models import Base, Application
from project_access import name_allowed, visible_names
from settings_store import get_settings, save_settings, public_settings


class ProjectScopeTests(unittest.TestCase):
    def user(self, grants, role='developer'):
        return SimpleNamespace(allowed_apps=grants, role=role)

    def test_scope_and_future_services(self):
        user = self.user(['project:docker-infra', 'opsflow/single-service'])
        for name in ('docker-infra/vulnera', 'docker-infra/new-service', 'opsflow/single-service'):
            self.assertTrue(name_allowed(user, name))
        for name in ('opsflow/private', 'docker-infra2/vulnera', 'docker-infra', 'docker-infra/', 'project:docker-infra'):
            self.assertFalse(name_allowed(user, name))
        self.assertEqual(visible_names(user, ['docker-infra/new-service', 'opsflow/private']), {'docker-infra/new-service'})

    def test_empty_null_and_admin(self):
        self.assertFalse(name_allowed(self.user([]), 'docker-infra/a'))
        self.assertTrue(name_allowed(self.user(None), 'docker-infra/a'))
        self.assertTrue(name_allowed(self.user([], 'admin'), 'docker-infra/a'))
        self.assertIsNone(visible_names(self.user(None), []))

    def test_real_database_names(self):
        engine = create_engine('sqlite:///:memory:')
        Base.metadata.create_all(engine)
        with Session(engine) as db:
            db.add_all([Application(name='docker-infra/a'), Application(name='opsflow/a')])
            db.commit()
            self.assertEqual(visible_names(self.user(['project:docker-infra']), (name for (name,) in db.query(Application.name).all())), {'docker-infra/a'})
        engine.dispose()

    def test_smtp_secret_still_saved_and_masked(self):
        engine = create_engine('sqlite:///:memory:')
        Base.metadata.create_all(engine)
        with Session(engine) as db:
            self.assertIsNone(get_settings(db).get('smtp_password'))
            import secrets
            value = secrets.token_urlsafe(24)
            save_settings(db, {'smtp_password': value})
            self.assertEqual(get_settings(db).get('smtp_password'), value)
            public = public_settings(db)
            self.assertNotIn('smtp_password', public)
            self.assertTrue(public['smtp_password_set'])
        engine.dispose()

    def test_scoped_api_boundaries(self):
        # Runs fully inside the app image; minimal local test environment may lack auth libraries.
        try:
            import main
        except ModuleNotFoundError as error:
            self.skipTest(str(error))
        from fastapi import HTTPException
        from unittest.mock import patch
        from models import User, Finding, ImageTag, Scan
        from parsers.base import ParseResult, ParsedFinding
        from ingest import persist_scan
        import permissions
        engine = create_engine('sqlite:///:memory:')
        Base.metadata.create_all(engine)
        with Session(engine) as db:
            permissions.seed_system_roles(db)
            actor = User(username='scoped-reviewer', role='security_engineer', allowed_apps=['project:docker-infra'])
            db.add(actor)
            db.commit()
            result = ParseResult([ParsedFinding(title='test finding', severity='high', unique_id='test-rule')], 'Trivy', 'Image Scan', 'JSON')
            for name in ('docker-infra/a', 'opsflow/b'):
                persist_scan(db, result, app_name=name, tag='3.3.0')
            self.assertEqual({a['name'] for a in main.list_apps(db, actor)}, {'docker-infra/a'})
            self.assertEqual({f['applicationName'] for f in main.list_findings(db=db, user=actor)}, {'docker-infra/a'})
            forbidden = db.query(Application).filter_by(name='opsflow/b').one()
            tag = db.query(ImageTag).filter_by(application_id=forbidden.id).one()
            scan = db.query(Scan).filter_by(image_tag_id=tag.id).one()
            finding = db.query(Finding).filter_by(scan_id=scan.id).one()
            for call in (lambda: main.get_app(forbidden.id, db, actor), lambda: main.tag_findings(tag.id, db, actor), lambda: main.get_finding(finding.id, db, actor), lambda: main.technical_report(tag.id, forbidden.id, db, actor)):
                with self.assertRaises(HTTPException) as ctx:
                    call()
                self.assertEqual(ctx.exception.status_code, 404)
            with patch.object(main, 'get_current_user', return_value=actor):
                self.assertTrue(main._authorize_import(None, db, None, 'docker-infra/new-service').startswith('user:'))
                with self.assertRaises(HTTPException) as ctx:
                    main._authorize_import(None, db, None, 'opsflow/private')
                self.assertEqual(ctx.exception.status_code, 403)
        engine.dispose()
