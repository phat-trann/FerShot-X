import unittest
from unittest.mock import Mock
from npm_ci_retry import COMMAND, install, retryable


class NpmRetryTests(unittest.TestCase):
    def run_install(self, results):
        run, sleep, report = Mock(side_effect=results), Mock(), Mock()
        code = install(run=run, sleep=sleep, report=report)
        return code, run, sleep

    def test_idle_timeout_recovers_without_changing_frozen_command(self):
        code, run, sleep = self.run_install([(1, "npm error code EIDLETIMEOUT"), (0, "installed")])
        self.assertEqual(code, 0)
        self.assertEqual(run.call_count, 2)
        sleep.assert_called_once_with(5)
        self.assertEqual(COMMAND[:2], ["npm", "ci"])

    def test_repeated_network_failure_stays_failed_after_three_attempts(self):
        code, run, sleep = self.run_install([(17, "npm error code ECONNRESET")] * 3)
        self.assertEqual(code, 17)
        self.assertEqual(run.call_count, 3)
        self.assertEqual([call.args[0] for call in sleep.call_args_list], [5, 15])

    def test_dependency_and_unknown_errors_fail_immediately(self):
        for error in ["EUSAGE", "ERESOLVE", "EINTEGRITY", "ETARGET", "E401", "E404"]:
            code, run, sleep = self.run_install([(1, f"npm error code {error}")])
            self.assertEqual(code, 1)
            self.assertEqual(run.call_count, 1)
            sleep.assert_not_called()
        self.assertFalse(retryable("Unknown failure EIDLETIMEOUT"))

    def test_legacy_and_color_output_are_classified(self):
        self.assertTrue(retryable("npm ERR! code ETIMEDOUT"))
        self.assertTrue(retryable("npm error code \x1b[31mEIDLETIMEOUT\x1b[0m"))
        self.assertFalse(retryable("npm error code EIDLETIMEOUT\nnpm error code ELIFECYCLE"))

    def test_success_never_retries_or_sleeps(self):
        code, run, sleep = self.run_install([(0, "ok")])
        self.assertEqual(code, 0)
        self.assertEqual(run.call_count, 1)
        sleep.assert_not_called()

    def test_network_retry_stops_on_subsequent_lockfile_failure(self):
        code, run, sleep = self.run_install([(1, "npm error code EIDLETIMEOUT"), (2, "npm error code EUSAGE")])
        self.assertEqual(code, 2)
        self.assertEqual(run.call_count, 2)
        sleep.assert_called_once_with(5)


if __name__ == "__main__":
    unittest.main()
