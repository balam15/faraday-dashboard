import unittest
from display_time import format_wib


class DisplayTimeTests(unittest.TestCase):
    def test_midnight_rollover(self):
        self.assertEqual(format_wib("2026-12-01T21:41:00Z"), "2026-12-02 04:41:00 WIB")

    def test_existing_offset(self):
        self.assertEqual(format_wib("2026-12-02T04:41:00+07:00"), "2026-12-02 04:41:00 WIB")

    def test_naive_legacy_utc(self):
        self.assertEqual(format_wib("2026-12-01T21:41:00"), "2026-12-02 04:41:00 WIB")

    def test_missing(self):
        self.assertIsNone(format_wib(None))
