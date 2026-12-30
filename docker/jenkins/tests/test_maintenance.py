import contextlib
import io
import os
from pathlib import Path
import subprocess
import sys
import unittest
from unittest.mock import Mock, patch


DIRECTORY = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(DIRECTORY))
import maintenance
import pipeline


ENV = {"DOCKER_HOST": "tcp://docker:2376", "DOCKER_TLS_VERIFY": "1",
       "DOCKER_CERT_PATH": "/certs/client", "BUILD_NUMBER": "51"}
CLIENT = ["docker", "--host", "tcp://docker:2376", "--tlsverify",
          "--tlscacert=/certs/client/ca.pem", "--tlscert=/certs/client/cert.pem",
          "--tlskey=/certs/client/key.pem"]
CACHE = ["buildx", "prune", "--builder", "default", "--max-used-space", "5GB", "--force"]


def tag(component, number):
    return f"my-tools-{component}:b{number}-a1232069f579"


class MaintenanceTests(unittest.TestCase):
    def setUp(self):
        self.images = [{"component": name, "tag": tag(name, 51), "id": "sha256:" + digit * 64}
                       for name, digit in (("backend", "1"), ("frontend", "2"))]
        self.data = {"release": "b51-a1232069f579", "images": self.images}
        self.tags = [tag("backend", n) for n in (10, 4, 51, 9, 50)]
        self.tags += [tag("frontend", n) for n in (49, 51, 50, 10)]
        self.tags += ["my-tools-ci-tools:local", "mariadb:10.5.5", "rabbitmq:3.11",
                      "my-tools-backend:rollback-20261228T205734Z-c306987c",
                      "my-tools-backend:latest", "registry/my-tools-backend:b1-a1232069f579",
                      "my-tools-frontend:b1-a1232069f579-other", "my-tools-backend:b2-abc"]

    def simulate(self, *, env=ENV, containers="", ids=None, failure=None):
        calls = []
        ids = ids or [image["id"] for image in self.images]
        responses = iter([containers, "\n".join(self.tags), *ids])

        def fake_docker(cmd, **kwargs):
            self.assertEqual(cmd[:len(CLIENT)], CLIENT)
            self.assertTrue(kwargs["check"])
            args = cmd[len(CLIENT):]
            calls.append(args)
            if args[:2] == failure:
                raise subprocess.CalledProcessError(1, cmd)
            if args[:2] == ["image", "rm"] or args == CACHE:
                return Mock(stdout="Total: 0B")
            return Mock(stdout=next(responses))

        output = io.StringIO()
        space = [Mock(free=3_200_000_000), Mock(free=18_200_000_000)]
        with patch.dict(os.environ, env, clear=True), patch.object(subprocess, "run", fake_docker), \
                patch.object(maintenance.shutil, "disk_usage", side_effect=space), \
                contextlib.redirect_stdout(output):
            maintenance.maintain(Path("/ci/workspace"), self.data)
        return calls, output.getvalue()

    def test_only_exact_old_tags_then_default_ci_cache_and_real_free_space_delta(self):
        calls, log = self.simulate()
        self.assertEqual(calls, [
            ["container", "ls", "--all", "--quiet"],
            ["image", "ls", "--filter", "label=com.bervan.release",
             "--format", "{{.Repository}}:{{.Tag}}"],
            ["image", "inspect", "--format", "{{.Id}}", tag("backend", 51)],
            ["image", "inspect", "--format", "{{.Id}}", tag("frontend", 51)],
            ["image", "rm", "--no-prune", tag("backend", 9), tag("backend", 4), tag("frontend", 10)],
            CACHE,
        ])
        self.assertIn("Less than 10 GB", log)
        self.assertIn("Total: 0B", log)
        self.assertIn("Net change in free space: +15.00 GB", log)

    def test_fewer_than_three_builds_only_trims_cache(self):
        self.tags = [image["tag"] for image in self.images]
        calls, _ = self.simulate()
        self.assertEqual(calls[4:], [CACHE])

    def test_missing_disk_metrics_skip_maintenance_without_contacting_docker(self):
        with patch.object(maintenance.shutil, "disk_usage", side_effect=OSError("unavailable")), \
                patch.object(subprocess, "run") as docker, contextlib.redirect_stdout(io.StringIO()) as log:
            maintenance.maintain(Path("/ci/workspace"), self.data)
            docker.assert_not_called()
            self.assertIn("Cannot measure free space", log.getvalue())

    def test_host_or_builder_override_never_contacts_docker(self):
        for key, value in (("DOCKER_HOST", "unix:///var/run/docker.sock"), ("DOCKER_TLS_VERIFY", "0"),
                           ("DOCKER_CERT_PATH", "/tmp"), ("DOCKER_CONTEXT", "other"),
                           ("BUILDX_BUILDER", "remote"), ("BUILDKIT_HOST", "tcp://other:1234"),
                           ("BUILDX_CONFIG", "/tmp"), ("BUILD_NUMBER", "50")):
            with self.subTest(key=key):
                calls, log = self.simulate(env={**ENV, key: value})
                self.assertEqual(calls, [])
                self.assertIn("maintenance stopped", log)

    def test_no_writes_if_daemon_is_busy_or_images_cannot_be_verified(self):
        for scenario in ({"containers": "abc123"}, {"ids": [self.images[0]["id"], "sha256:" + "3" * 64]},
                         {"failure": ["image", "ls"]}, {"failure": ["image", "inspect"]}):
            with self.subTest(scenario=scenario):
                calls, log = self.simulate(**scenario)
                self.assertTrue(all(call[1] in ("ls", "inspect") for call in calls))
                self.assertIn("maintenance stopped", log)

    def test_ambiguous_newer_and_missing_current_tags_prevent_all_writes(self):
        original = self.tags
        for tags in (original + [tag("backend", 52)], original + ["my-tools-frontend:b10-0123456789ab"],
                     original[3:]):
            self.tags = tags
            calls, log = self.simulate()
            self.assertTrue(all(call[1] in ("ls", "inspect") for call in calls))
            self.assertIn("maintenance stopped", log)

    def test_failed_cleanup_warns_without_more_aggressive_retry(self):
        for failure in (["image", "rm"], ["buildx", "prune"]):
            calls, log = self.simulate(failure=failure)
            self.assertEqual(calls[-1][:2], failure)
            self.assertEqual(sum(call[:2] == failure for call in calls), 1)
            self.assertIn("maintenance stopped", log)

    def test_maintenance_runs_only_after_successful_promotion(self):
        jenkinsfile = (DIRECTORY / "Jenkinsfile").read_text()
        self.assertLess(jenkinsfile.index("success {"), jenkinsfile.index("pipeline.py promote"))
        with patch.object(pipeline.signal, "signal"), patch.object(sys, "argv", ["pipeline.py", "promote"]), \
                patch.object(pipeline, "Pipeline") as factory, patch.object(pipeline, "maintain") as maintain:
            job = factory.return_value
            job.promote.side_effect = [ValueError("snapshot incomplete"), self.data]
            with self.assertRaises(ValueError):
                pipeline.main()
            maintain.assert_not_called()
            pipeline.main()
            maintain.assert_called_once_with(job.workspace, self.data)


if __name__ == "__main__":
    unittest.main()
