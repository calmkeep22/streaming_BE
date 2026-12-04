from pathlib import Path
import unittest


class MediaPortExposureTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.compose = (Path(__file__).resolve().parents[1] / 'media' / 'compose.yml').read_text()

    def test_webrtc_udp_is_public_for_browser_media_transport(self):
        self.assertIn('0.0.0.0:8189:8189/udp', self.compose)

    def test_control_and_publish_ports_remain_loopback_only(self):
        for port in ('1935', '8889', '9997'):
            with self.subTest(port=port):
                self.assertIn(f'127.0.0.1:{port}:{port}', self.compose)


if __name__ == '__main__':
    unittest.main()
